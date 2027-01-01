-- WhatsApp delivery is off until Meta has approved the account and the template. It costs Rs 0.30 a message, paid in advance.
INSERT INTO public.feature_switches (name, what) VALUES ('whatsapp', 'Issuers can send certificates on WhatsApp for Rs 0.30 a message. Needs Meta''s approval');

CREATE FUNCTION public.whatsapp_price_paise()
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 30 $$;

CREATE TABLE public.whatsapp_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  account_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  messages integer NOT NULL CHECK (messages BETWEEN 100 AND 100000),
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  provider_order_id text UNIQUE,
  provider_payment_id text UNIQUE,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX whatsapp_orders_organization_idx ON public.whatsapp_orders(organization_id) WHERE paid_at IS NOT NULL;
-- One line for each message. It holds no personal details, so it stays when a closed account's messages are removed.
CREATE TABLE public.whatsapp_charges (
  message_id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  amount_paise integer NOT NULL,
  returned_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX whatsapp_charges_organization_idx ON public.whatsapp_charges(organization_id) WHERE returned_at IS NULL;
CREATE INDEX certificate_whatsapp_unconfirmed_idx ON public.certificate_whatsapp(updated_at) WHERE status = 'unconfirmed';
ALTER TABLE public.whatsapp_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_charges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_orders, public.whatsapp_charges FROM PUBLIC, anon, authenticated, service_role;

-- A message is charged when it is queued, so two batches cannot spend the same money. It is given back if the message is not sent.
CREATE FUNCTION public.charge_whatsapp()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.whatsapp_charges (message_id, organization_id, amount_paise) SELECT n.id, n.organization_id, public.whatsapp_price_paise() FROM new_rows AS n;
  RETURN NULL;
END;
$$;
CREATE TRIGGER charge_whatsapp AFTER INSERT ON public.certificate_whatsapp
REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.charge_whatsapp();
CREATE FUNCTION public.return_whatsapp_charge()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- WhatsApp can report a delivery after a failure. The charge then counts again, once.
  UPDATE public.whatsapp_charges SET returned_at = CASE WHEN NEW.status = 'failed' THEN now() END WHERE message_id = NEW.id;
  RETURN NULL;
END;
$$;
CREATE TRIGGER return_whatsapp_charge AFTER UPDATE OF status ON public.certificate_whatsapp
FOR EACH ROW WHEN (NEW.status IS DISTINCT FROM OLD.status AND (NEW.status = 'failed' OR OLD.status IN ('failed', 'unconfirmed'))) EXECUTE FUNCTION public.return_whatsapp_charge();

CREATE FUNCTION public.whatsapp_balance_paise(_organization_id uuid)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT sum(o.amount_paise) FROM public.whatsapp_orders AS o WHERE o.organization_id = _organization_id AND o.paid_at IS NOT NULL), 0)
    - coalesce((SELECT sum(c.amount_paise) FROM public.whatsapp_charges AS c WHERE c.organization_id = _organization_id AND c.returned_at IS NULL), 0);
$$;

-- As before, plus the switch and the price.
CREATE OR REPLACE FUNCTION public.queue_certificate_whatsapp(
  _batch_id uuid DEFAULT NULL, _certificate_id uuid DEFAULT NULL, _phone text DEFAULT NULL, _consent boolean DEFAULT false
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  organization uuid;
  single boolean := _certificate_id IS NOT NULL;
  number text := nullif(btrim(_phone), '');
  result jsonb;
  balance bigint;
  short integer;
BEGIN
  IF (_batch_id IS NULL) = (_certificate_id IS NULL) THEN RAISE EXCEPTION 'Choose a batch or a certificate' USING ERRCODE = 'PT400'; END IF;
  organization := CASE WHEN single THEN (SELECT organization_id FROM public.certificates WHERE id = _certificate_id)
    ELSE (SELECT organization_id FROM public.certificate_batches WHERE id = _batch_id) END;
  IF organization IS NULL OR NOT (public.is_org_admin(auth.uid(), organization) OR public.is_support(auth.uid())) THEN
    RAISE EXCEPTION 'Certificates unavailable' USING ERRCODE = '42501';
  END IF;
  PERFORM public.require_feature('whatsapp');
  IF _consent IS NOT TRUE THEN
    RAISE EXCEPTION 'Confirm that the recipients agreed to get WhatsApp messages' USING ERRCODE = 'PT400';
  END IF;
  IF (SELECT s.state = 'held' FROM public.organizations AS o, public.free_allowance_state(o.owner_id, o.name) AS s WHERE o.id = organization) THEN
    RAISE EXCEPTION 'This account is being checked. Contact support to send WhatsApp messages.' USING ERRCODE = 'PT409';
  END IF;
  IF number IS NOT NULL AND public.whatsapp_number(number) IS NULL THEN
    RAISE EXCEPTION 'Enter a valid mobile number, with its country code if it is not Indian' USING ERRCODE = 'PT400';
  END IF;

  -- One at a time for an organisation, because its messages share one balance.
  PERFORM pg_advisory_xact_lock(hashtextextended('whatsapp:' || organization::text, 0));
  IF single AND number IS NOT NULL THEN
    UPDATE public.certificates SET recipient_phone = public.whatsapp_number(number)
    WHERE id = _certificate_id AND recipient_phone IS DISTINCT FROM public.whatsapp_number(number);
  END IF;

  WITH picked AS (
    SELECT c.id, c.batch_id, n.phone, CASE
      WHEN c.status <> 'active' OR c.valid_until <= now() THEN 'inactive'
      WHEN nullif(btrim(c.recipient_phone), '') IS NULL THEN 'missing'
      -- A web address in the name would turn the message into someone's advert.
      WHEN n.phone IS NULL OR c.recipient_name ~* '(://|www\.)' THEN 'invalid'
      WHEN EXISTS (SELECT 1 FROM public.whatsapp_opt_outs AS s WHERE s.phone = n.phone) THEN 'stopped'
      WHEN CASE WHEN single
        THEN EXISTS (SELECT 1 FROM public.certificate_whatsapp AS m WHERE m.certificate_id = c.id AND m.status IN ('queued', 'sending'))
          OR (SELECT count(*) FROM public.certificate_whatsapp AS m WHERE m.certificate_id = c.id AND m.created_at > now() - interval '1 day') >= 3
        ELSE EXISTS (SELECT 1 FROM public.certificate_whatsapp AS m WHERE m.certificate_id = c.id AND m.status <> 'failed') END THEN 'already'
      ELSE 'queued' END AS outcome
    FROM public.certificates AS c
    CROSS JOIN LATERAL (SELECT public.whatsapp_number(c.recipient_phone) AS phone) AS n
    WHERE CASE WHEN single THEN c.id = _certificate_id ELSE c.batch_id = _batch_id END AND c.status <> 'draft'
  ), added AS (
    INSERT INTO public.certificate_whatsapp (certificate_id, organization_id, batch_id, phone, consent_by)
    SELECT p.id, organization, p.batch_id, p.phone, auth.uid() FROM picked AS p WHERE p.outcome = 'queued'
    RETURNING 1
  )
  SELECT jsonb_build_object('queued', (SELECT count(*) FROM added),
    'already', count(*) FILTER (WHERE outcome = 'already'), 'missing', count(*) FILTER (WHERE outcome = 'missing'),
    'invalid', count(*) FILTER (WHERE outcome = 'invalid'), 'stopped', count(*) FILTER (WHERE outcome = 'stopped'),
    'inactive', count(*) FILTER (WHERE outcome = 'inactive'))
  INTO result FROM picked;

  -- The charges are in by now. All of them or none: a batch is not sent in part.
  balance := public.whatsapp_balance_paise(organization);
  IF (result->>'queued')::integer > 0 AND balance < 0 THEN
    short := ceil(-balance / public.whatsapp_price_paise()::numeric);
    RAISE EXCEPTION 'This needs % and you have % left. Nothing was sent. Buy more messages first.',
      result->>'queued' || CASE WHEN (result->>'queued')::integer = 1 THEN ' message' ELSE ' messages' END,
      greatest((result->>'queued')::integer - short, 0) USING ERRCODE = 'PT402';
  END IF;
  RETURN result;
END;
$$;

-- As before, plus the switch, and money back for a message that WhatsApp never confirmed.
CREATE OR REPLACE FUNCTION public.claim_certificate_whatsapp()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE work uuid := gen_random_uuid();
BEGIN
  UPDATE public.certificate_whatsapp SET status = 'unconfirmed', detail = 'Sending was interrupted', lease_until = NULL, updated_at = now()
  WHERE status = 'sending' AND lease_until < now();
  -- If news still comes later, the charge counts again.
  UPDATE public.whatsapp_charges AS c SET returned_at = now() FROM public.certificate_whatsapp AS m
  WHERE m.status = 'unconfirmed' AND m.updated_at < now() - interval '2 days' AND c.message_id = m.id AND c.returned_at IS NULL;
  -- After a long stop, old news is not sent. The charge is given back.
  UPDATE public.certificate_whatsapp SET status = 'failed', detail = 'Waited too long to be sent', updated_at = now()
  WHERE status = 'queued' AND created_at < now() - interval '3 days';
  IF NOT public.feature_on('whatsapp') THEN RETURN NULL; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('claim_certificate_whatsapp', 0));
  -- Someone may have replied STOP, or a certificate may have been revoked, since it was queued.
  UPDATE public.certificate_whatsapp AS m SET status = 'failed', updated_at = now(),
    detail = CASE WHEN c.status = 'active' THEN 'This person asked not to be messaged' ELSE 'The certificate is no longer valid' END
  FROM public.certificates AS c
  WHERE m.status = 'queued' AND c.id = m.certificate_id
    AND (c.status <> 'active' OR EXISTS (SELECT 1 FROM public.whatsapp_opt_outs AS s WHERE s.phone = m.phone));

  UPDATE public.certificate_whatsapp SET status = 'sending', group_id = work,
    lease_until = now() + interval '3 minutes', updated_at = now()
  WHERE id IN (SELECT q.id FROM public.certificate_whatsapp AS q WHERE q.status = 'queued' ORDER BY q.created_at, q.id LIMIT 20);
  IF NOT FOUND THEN RETURN NULL; END IF;

  RETURN (SELECT jsonb_build_object('group_id', work, 'messages', jsonb_agg(jsonb_build_object(
      'id', m.id, 'phone', m.phone, 'recipient_name', c.recipient_name,
      'recipient_token', c.recipient_token, 'code', c.serial_number, 'org_name', b.org_name, 'language', c.language) ORDER BY m.created_at, m.id))
    FROM public.certificate_whatsapp AS m
    JOIN public.certificates AS c ON c.id = m.certificate_id
    CROSS JOIN LATERAL public.get_org_branding_for_certificate(c.id) AS b
    WHERE m.group_id = work AND m.status = 'sending');
END;
$$;

-- As before, plus what a message costs and how many are left.
CREATE OR REPLACE FUNCTION public.get_batch_whatsapp_status(_batch_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH latest AS (
    SELECT DISTINCT ON (m.certificate_id) m.status FROM public.certificate_whatsapp AS m
    WHERE m.batch_id = _batch_id ORDER BY m.certificate_id, m.created_at DESC, m.id
  )
  SELECT jsonb_build_object(
    'with_number', (SELECT count(*) FROM public.certificates AS c WHERE c.batch_id = b.id AND c.status = 'active' AND nullif(btrim(c.recipient_phone), '') IS NOT NULL),
    -- The same rule as queue_certificate_whatsapp, so nobody is asked to pay for a message that will not be sent.
    'to_send', (SELECT count(*) FROM public.certificates AS c CROSS JOIN LATERAL (SELECT public.whatsapp_number(c.recipient_phone) AS phone) AS n
      WHERE c.batch_id = b.id AND c.status = 'active' AND (c.valid_until IS NULL OR c.valid_until > now()) AND n.phone IS NOT NULL AND c.recipient_name !~* '(://|www\.)'
        AND NOT EXISTS (SELECT 1 FROM public.whatsapp_opt_outs AS s WHERE s.phone = n.phone)
        AND NOT EXISTS (SELECT 1 FROM public.certificate_whatsapp AS m WHERE m.certificate_id = c.id AND m.status <> 'failed')),
    'statuses', (SELECT coalesce(jsonb_object_agg(s.status, s.n), '{}'::jsonb) FROM (SELECT status, count(*) AS n FROM latest GROUP BY status) AS s),
    'organization_id', b.organization_id, 'price_paise', public.whatsapp_price_paise(),
    'left', greatest(public.whatsapp_balance_paise(b.organization_id) / public.whatsapp_price_paise(), 0),
    'paid_plan', public.organization_plan(b.organization_id) <> 'free')
  FROM public.certificate_batches AS b
  WHERE b.id = _batch_id AND public.is_org_member(auth.uid(), b.organization_id);
$$;

-- Buying messages. The amount is worked out here, never on the page.
CREATE FUNCTION public.create_whatsapp_order(_organization_id uuid, _messages integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE made public.whatsapp_orders;
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.require_feature('whatsapp');
  IF public.organization_plan(_organization_id) = 'free' THEN RAISE EXCEPTION 'WhatsApp delivery is a paid add-on. Buy a pack to use it.' USING ERRCODE = 'PT403'; END IF;
  IF _messages IS NULL OR _messages NOT BETWEEN 100 AND 100000 THEN RAISE EXCEPTION 'Choose from 100 to 1,00,000 messages' USING ERRCODE = 'PT400'; END IF;
  INSERT INTO public.whatsapp_orders (organization_id, account_id, messages, amount_paise)
  VALUES (_organization_id, auth.uid(), _messages, _messages * public.whatsapp_price_paise()) RETURNING * INTO made;
  RETURN jsonb_build_object('id', made.id, 'amount_paise', made.amount_paise);
END;
$$;
CREATE FUNCTION public.link_whatsapp_order(_id uuid, _provider_order_id text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  WITH linked AS (UPDATE public.whatsapp_orders SET provider_order_id = _provider_order_id WHERE id = _id AND provider_order_id IS NULL RETURNING 1)
  SELECT EXISTS (SELECT 1 FROM linked);
$$;
-- The number of messages bought. NULL when the order is not one of these.
CREATE FUNCTION public.settle_whatsapp_order(_provider_order_id text, _provider_payment_id text, _amount_paise integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE bought public.whatsapp_orders;
BEGIN
  SELECT * INTO bought FROM public.whatsapp_orders WHERE provider_order_id = _provider_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF bought.amount_paise <> _amount_paise THEN RAISE EXCEPTION 'Captured payment does not match its order' USING ERRCODE = 'PT409'; END IF;
  IF bought.paid_at IS NULL THEN UPDATE public.whatsapp_orders SET paid_at = now(), provider_payment_id = _provider_payment_id WHERE id = bought.id;
  ELSIF bought.provider_payment_id <> _provider_payment_id THEN RAISE EXCEPTION 'This order was already paid by another payment' USING ERRCODE = 'PT409';
  END IF;
  RETURN bought.messages;
END;
$$;

REVOKE ALL ON FUNCTION public.whatsapp_price_paise(), public.charge_whatsapp(), public.return_whatsapp_charge(), public.whatsapp_balance_paise(uuid),
  public.create_whatsapp_order(uuid, integer), public.link_whatsapp_order(uuid, text), public.settle_whatsapp_order(text, text, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_whatsapp_order(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.link_whatsapp_order(uuid, text), public.settle_whatsapp_order(text, text, integer) TO service_role;
