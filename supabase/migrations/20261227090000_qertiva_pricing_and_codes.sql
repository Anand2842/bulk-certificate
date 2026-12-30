-- Everyone who signed up under the 50-certificate offer keeps it.
INSERT INTO public.certificate_credit_accounts (account_id, balance)
SELECT id, 50 FROM auth.users
ON CONFLICT (account_id) DO NOTHING;

ALTER TABLE public.certificate_credit_accounts ALTER COLUMN balance SET DEFAULT 25;

CREATE OR REPLACE FUNCTION public.certificate_credit_balance(_organization_id uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_org_member(auth.uid(), _organization_id) THEN
    RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501';
  END IF;

  RETURN (
    SELECT coalesce(a.balance, 25)
    FROM public.organizations AS o
    LEFT JOIN public.certificate_credit_accounts AS a ON a.account_id = o.owner_id
    WHERE o.id = _organization_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.my_certificate_credit_balance()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE WHEN auth.uid() IS NOT NULL THEN coalesce(
    (SELECT balance FROM public.certificate_credit_accounts WHERE account_id = auth.uid()), 25
  ) END;
$$;

CREATE OR REPLACE FUNCTION public.settle_certificate_credit_order(
  _provider_order_id text, _provider_payment_id text, _amount_paise integer
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  purchase public.certificate_credit_orders%ROWTYPE;
  new_balance integer;
BEGIN
  SELECT * INTO STRICT purchase FROM public.certificate_credit_orders
  WHERE provider_order_id = _provider_order_id FOR UPDATE;

  IF purchase.amount_paise IS DISTINCT FROM _amount_paise OR nullif(_provider_payment_id, '') IS NULL
    OR (purchase.provider_payment_id IS NOT NULL AND purchase.provider_payment_id <> _provider_payment_id) THEN
    RAISE EXCEPTION 'Payment does not match the order';
  END IF;

  IF purchase.paid_at IS NULL THEN
    UPDATE public.certificate_credit_orders
    SET paid_at = now(), provider_payment_id = _provider_payment_id WHERE id = purchase.id;

    INSERT INTO public.certificate_credit_accounts AS wallet (account_id, balance)
    VALUES (purchase.account_id, 25 + purchase.quantity)
    ON CONFLICT (account_id) DO UPDATE SET balance = wallet.balance + purchase.quantity;
  END IF;

  SELECT balance INTO STRICT new_balance FROM public.certificate_credit_accounts
  WHERE account_id = purchase.account_id;
  RETURN new_balance;
END;
$$;

CREATE OR REPLACE FUNCTION public.quote_certificate_credits(_quantity integer, _coupon text DEFAULT NULL)
RETURNS TABLE(subtotal_paise integer, total_paise integer, discount_percent integer, coupon_code text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  -- Launch month runs from 19 January 2027. src/lib/pricing.ts switches at the same moment.
  launch_offer boolean := now() < '2027-02-19 00:00:00+05:30'::timestamptz;
BEGIN
  subtotal_paise := CASE _quantity
    WHEN 100 THEN CASE WHEN launch_offer THEN 49900 ELSE 99900 END
    WHEN 500 THEN CASE WHEN launch_offer THEN 199900 ELSE 399900 END
    WHEN 2000 THEN CASE WHEN launch_offer THEN 599900 ELSE 1199900 END
  END;
  IF subtotal_paise IS NULL THEN
    RAISE EXCEPTION 'Choose a valid credit pack' USING ERRCODE = 'PT400';
  END IF;

  coupon_code := nullif(upper(btrim(_coupon)), '');
  discount_percent := 0;
  IF coupon_code IS NOT NULL THEN
    SELECT c.discount_percent INTO discount_percent
    FROM public.certificate_coupons AS c
    WHERE c.code = coupon_code AND c.enabled AND c.starts_at <= now()
      AND (c.ends_at IS NULL OR c.ends_at > now());
    IF NOT FOUND THEN
      RAISE EXCEPTION 'This coupon is invalid or expired' USING ERRCODE = 'PT400';
    END IF;
  END IF;
  total_paise := subtotal_paise - subtotal_paise * discount_percent / 100;
  RETURN NEXT;
END;
$$;

-- Reissued certificates use the Qertiva code format. Codes already issued stay as they are.
CREATE OR REPLACE FUNCTION public.manage_certificate_lifecycle(
  _certificate_id uuid,
  _action text,
  _reason text,
  _request_id uuid,
  _legacy_config jsonb DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  original public.certificates;
  previous public.certificate_lifecycle_events;
  actor uuid := auth.uid();
  note text := btrim(_reason, E' \t\n\r');
  event_action text;
  config jsonb;
  public_fields text[];
  work_id uuid;
  replacement_serial text;
BEGIN
  IF _request_id IS NULL OR note IS NULL OR char_length(note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Enter a reason of 1 to 500 characters' USING ERRCODE = 'PT400';
  END IF;
  event_action := CASE _action
    WHEN 'revoke' THEN 'revoked' WHEN 'expire' THEN 'expired' WHEN 'reissue' THEN 'reissue_requested'
  END;
  IF event_action IS NULL THEN RAISE EXCEPTION 'Unknown lifecycle action' USING ERRCODE = 'PT400'; END IF;

  SELECT c.* INTO original FROM public.certificates AS c
  WHERE c.id = _certificate_id AND c.status <> 'draft'
    AND public.is_org_admin(actor, c.organization_id)
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Certificate unavailable' USING ERRCODE = '42501'; END IF;

  SELECT e.* INTO previous FROM public.certificate_lifecycle_events AS e WHERE e.id = _request_id;
  IF FOUND THEN
    IF previous.certificate_id = original.id AND previous.actor_id = actor
      AND previous.action = event_action AND previous.reason = note THEN RETURN previous.id; END IF;
    RAISE EXCEPTION 'Lifecycle request ID already used' USING ERRCODE = 'PT409';
  END IF;

  IF _action = 'reissue' THEN
    IF original.status NOT IN ('active', 'revoked', 'expired') THEN
      RAISE EXCEPTION 'Use the replacement certificate for a new reissue' USING ERRCODE = 'PT409';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.certificate_lifecycle_events AS e
      JOIN public.certificate_batches AS b ON b.id = e.batch_id
      WHERE e.certificate_id = original.id AND e.action = 'reissue_requested'
        AND b.status IN ('pending', 'processing')
    ) THEN
      RAISE EXCEPTION 'A replacement is already being prepared' USING ERRCODE = 'PT409';
    END IF;

    SELECT p.render_config INTO config FROM public.certificate_batch_designs AS p
    WHERE p.batch_id = original.batch_id AND p.template_id = original.template_id;
    IF NOT FOUND THEN
      SELECT b.render_config INTO config FROM public.certificate_batches AS b
      WHERE b.id = original.batch_id AND b.template_id = original.template_id
        AND b.generation_request_id IS NULL AND public.valid_certificate_render_config(b.render_config);
    END IF;
    IF config IS NULL THEN
      IF _legacy_config IS NULL THEN
        RAISE EXCEPTION 'Load the saved template to reissue this older certificate' USING ERRCODE = 'PT422';
      END IF;
      IF NOT public.valid_certificate_render_config(_legacy_config) THEN
        RAISE EXCEPTION 'Saved template configuration is invalid' USING ERRCODE = 'PT400';
      END IF;
      config := _legacy_config;
    END IF;

    SELECT coalesce(original.verification_fields, t.verification_fields) INTO STRICT public_fields
    FROM public.templates AS t WHERE t.id = original.template_id;
    config := jsonb_set(config, '{issueDate}', to_jsonb(now()), true);
    replacement_serial := 'QRT-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY') || '-'
      || upper(left(replace(gen_random_uuid()::text, '-', ''), 16));
    work_id := public.queue_certificate_generation_v2(
      original.organization_id, 'Reissue ' || original.serial_number,
      jsonb_build_array(jsonb_build_object(
        'template_id', original.template_id, 'serial_number', replacement_serial,
        'recipient_name', original.recipient_name, 'recipient_email', original.recipient_email,
        'recipient_data', original.recipient_data
      )),
      jsonb_build_array(jsonb_build_object(
        'template_id', original.template_id, 'config', config, 'verification_fields', public_fields
      )),
      _request_id
    );
  ELSE
    IF original.status <> 'active' THEN
      RAISE EXCEPTION 'Only active certificates can be revoked or expired' USING ERRCODE = 'PT409';
    END IF;
    UPDATE public.certificates SET status = event_action,
      revoked_at = CASE WHEN _action = 'revoke' THEN clock_timestamp() ELSE revoked_at END
    WHERE id = original.id;
  END IF;

  INSERT INTO public.certificate_lifecycle_events(
    id, organization_id, certificate_id, action, previous_status, reason, actor_id, batch_id, replacement_serial
  ) VALUES (
    _request_id, original.organization_id, original.id, event_action, original.status, note, actor, work_id, replacement_serial
  );
  RETURN _request_id;
END;
$$;
