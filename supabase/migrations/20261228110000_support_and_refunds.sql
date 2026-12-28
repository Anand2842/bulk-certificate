-- Support staff work under their own sign-in. They never act as the customer: every change
-- carries the staff member's own ID and a reason. Add someone from the SQL editor:
--   INSERT INTO public.support_staff (user_id, role) SELECT id, 'admin' FROM auth.users WHERE email = '...';
CREATE TABLE public.support_staff (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'support' CHECK (role IN ('support', 'admin')),
  added_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.support_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  organization_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  action text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 3 AND 500),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX support_actions_organization_idx ON public.support_actions(organization_id, created_at DESC);

CREATE FUNCTION public.is_support(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.support_staff AS s WHERE s.user_id = _user_id);
$$;
CREATE FUNCTION public.am_i_support()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.is_support(auth.uid());
$$;
CREATE FUNCTION public.require_support()
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_support(auth.uid()) THEN RAISE EXCEPTION 'Support access required' USING ERRCODE = '42501'; END IF;
  RETURN auth.uid();
END;
$$;

-- Support functions name one organisation for the length of their own transaction. The
-- setting does nothing for anyone who is not support staff.
CREATE OR REPLACE FUNCTION public.is_org_admin(_user_id uuid, _org_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE user_id = _user_id AND organization_id = _org_id AND role IN ('owner', 'admin')
  ) OR (current_setting('qertiva.support_organization', true) = _org_id::text AND public.is_support(_user_id));
$$;

-- Payments -------------------------------------------------------------------------------
CREATE SEQUENCE public.credit_receipt_numbers;
ALTER TABLE public.certificate_credit_orders
  ADD COLUMN receipt_number bigint UNIQUE,
  ADD COLUMN last_problem text;
UPDATE public.certificate_credit_orders AS o SET receipt_number = nextval('public.credit_receipt_numbers')
FROM (SELECT id FROM public.certificate_credit_orders WHERE paid_at IS NOT NULL ORDER BY paid_at) AS paid WHERE paid.id = o.id;
CREATE INDEX certificate_credit_orders_account_idx ON public.certificate_credit_orders(account_id, created_at DESC);

CREATE TABLE public.payment_events (
  event_id text PRIMARY KEY,
  event text NOT NULL,
  provider_payment_id text,
  outcome text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.certificate_credit_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.certificate_credit_orders(id),
  quantity integer NOT NULL CHECK (quantity >= 0),
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  reason text NOT NULL,
  requested_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  provider_refund_id text UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processed', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE UNIQUE INDEX certificate_credit_refunds_pending_idx ON public.certificate_credit_refunds(order_id) WHERE status = 'pending';
CREATE INDEX certificate_credit_refunds_order_idx ON public.certificate_credit_refunds(order_id);

ALTER TABLE public.support_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificate_credit_refunds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.support_staff, public.support_actions, public.payment_events, public.certificate_credit_refunds
FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.credit_receipt_numbers FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.payment_events TO service_role;

CREATE OR REPLACE FUNCTION public.settle_certificate_credit_order(
  _provider_order_id text, _provider_payment_id text, _amount_paise integer
)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE purchase public.certificate_credit_orders%ROWTYPE;
BEGIN
  SELECT * INTO STRICT purchase FROM public.certificate_credit_orders
  WHERE provider_order_id = _provider_order_id FOR UPDATE;

  IF purchase.amount_paise IS DISTINCT FROM _amount_paise OR nullif(_provider_payment_id, '') IS NULL
    OR (purchase.provider_payment_id IS NOT NULL AND purchase.provider_payment_id <> _provider_payment_id) THEN
    RAISE EXCEPTION 'Payment does not match the order' USING ERRCODE = 'PT422';
  END IF;

  IF purchase.paid_at IS NULL THEN
    UPDATE public.certificate_credit_orders SET paid_at = now(), provider_payment_id = _provider_payment_id,
      receipt_number = nextval('public.credit_receipt_numbers'), last_problem = NULL WHERE id = purchase.id;
    INSERT INTO public.certificate_credit_accounts AS wallet (account_id, balance)
    VALUES (purchase.account_id, purchase.quantity)
    ON CONFLICT (account_id) DO UPDATE SET balance = wallet.balance + purchase.quantity;
    INSERT INTO public.certificate_credit_entries (account_id, reason, paid_change, reference_id)
    VALUES (purchase.account_id, 'purchase', purchase.quantity, purchase.id);
  END IF;
  RETURN public.available_certificates(purchase.account_id);
END;
$$;

CREATE FUNCTION public.note_payment_problem(_provider_order_id text, _problem text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.certificate_credit_orders SET last_problem = left(_problem, 300)
  WHERE provider_order_id = _provider_order_id AND paid_at IS NULL;
$$;

-- Only unused credits can be refunded. They leave the balance before the money moves, so
-- they cannot be spent while Razorpay works, and they come back if the refund fails.
CREATE FUNCTION public.begin_credit_refund(_order_id uuid, _quantity integer, _reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := public.require_support();
  purchase public.certificate_credit_orders;
  refund public.certificate_credit_refunds;
  done_quantity integer;
  done_amount integer;
BEGIN
  SELECT * INTO purchase FROM public.certificate_credit_orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR purchase.paid_at IS NULL THEN RAISE EXCEPTION 'This order has no payment to refund' USING ERRCODE = 'PT409'; END IF;
  -- Pressing Refund again after a lost response continues the same refund.
  SELECT * INTO refund FROM public.certificate_credit_refunds WHERE order_id = _order_id AND status = 'pending';
  IF NOT FOUND THEN
    SELECT coalesce(sum(r.quantity), 0), coalesce(sum(r.amount_paise), 0) INTO done_quantity, done_amount
    FROM public.certificate_credit_refunds AS r WHERE r.order_id = _order_id AND r.status = 'processed';
    IF _quantity IS NULL OR _quantity < 1 OR _quantity > purchase.quantity - done_quantity OR done_amount >= purchase.amount_paise THEN
      RAISE EXCEPTION 'Choose 1 to % credits', purchase.quantity - done_quantity USING ERRCODE = 'PT409';
    END IF;
    UPDATE public.certificate_credit_accounts SET balance = balance - _quantity
    WHERE account_id = purchase.account_id AND balance >= _quantity;
    IF NOT FOUND THEN RAISE EXCEPTION 'Only unused credits can be refunded' USING ERRCODE = 'PT409'; END IF;
    INSERT INTO public.certificate_credit_refunds (order_id, quantity, amount_paise, reason, requested_by)
    VALUES (_order_id, _quantity, CASE WHEN _quantity = purchase.quantity - done_quantity THEN purchase.amount_paise - done_amount
      ELSE least(purchase.amount_paise - done_amount, round(purchase.amount_paise::numeric * _quantity / purchase.quantity)::integer) END, _reason, actor)
    RETURNING * INTO refund;
    INSERT INTO public.certificate_credit_entries (account_id, reason, paid_change, reference_id)
    VALUES (purchase.account_id, 'refund', -_quantity, refund.id);
    INSERT INTO public.support_actions (actor_id, organization_id, action, detail, reason)
    VALUES (actor, (SELECT o.id FROM public.organizations AS o WHERE o.owner_id = purchase.account_id ORDER BY o.created_at LIMIT 1),
      'refund', jsonb_build_object('order_id', _order_id, 'refund_id', refund.id, 'quantity', _quantity, 'amount_paise', refund.amount_paise), _reason);
  END IF;
  RETURN jsonb_build_object('id', refund.id, 'payment_id', purchase.provider_payment_id, 'amount_paise', refund.amount_paise, 'quantity', refund.quantity);
END;
$$;

-- Called with Razorpay's answer and again by its webhooks, in any order and any number of times.
CREATE FUNCTION public.record_credit_refund(_payment_id text, _provider_refund_id text, _amount_paise integer, _status text, _refund_id uuid DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  purchase public.certificate_credit_orders;
  refund public.certificate_credit_refunds;
  taken integer;
BEGIN
  IF _status NOT IN ('pending', 'processed', 'failed') THEN RAISE EXCEPTION 'Unknown refund status'; END IF;
  SELECT * INTO purchase FROM public.certificate_credit_orders WHERE provider_payment_id = _payment_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'unknown_payment'; END IF;
  SELECT * INTO refund FROM public.certificate_credit_refunds AS r
  WHERE r.order_id = purchase.id AND (r.provider_refund_id = _provider_refund_id OR r.id = _refund_id)
  ORDER BY (r.provider_refund_id = _provider_refund_id) DESC NULLS LAST LIMIT 1;

  IF NOT FOUND THEN
    IF _status = 'failed' THEN RETURN 'ignored'; END IF;
    -- A refund made in the Razorpay dashboard. Take back what is still unused.
    SELECT least(coalesce(max(a.balance), 0), round(purchase.quantity::numeric * _amount_paise / purchase.amount_paise)::integer) INTO taken
    FROM public.certificate_credit_accounts AS a WHERE a.account_id = purchase.account_id;
    UPDATE public.certificate_credit_accounts SET balance = balance - taken WHERE account_id = purchase.account_id;
    INSERT INTO public.certificate_credit_refunds (order_id, quantity, amount_paise, reason, provider_refund_id, status, finished_at)
    VALUES (purchase.id, taken, _amount_paise, 'Refunded in the Razorpay dashboard', _provider_refund_id, 'processed', now())
    RETURNING * INTO refund;
    INSERT INTO public.certificate_credit_entries (account_id, reason, paid_change, reference_id)
    VALUES (purchase.account_id, 'refund', -taken, refund.id);
    RETURN 'processed';
  END IF;

  IF refund.status <> 'pending' THEN RETURN refund.status; END IF;
  UPDATE public.certificate_credit_refunds SET provider_refund_id = coalesce(provider_refund_id, _provider_refund_id),
    status = _status, finished_at = CASE WHEN _status <> 'pending' THEN now() END WHERE id = refund.id;
  IF _status = 'failed' THEN
    UPDATE public.certificate_credit_accounts SET balance = balance + refund.quantity WHERE account_id = purchase.account_id;
    INSERT INTO public.certificate_credit_entries (account_id, reason, paid_change, reference_id)
    VALUES (purchase.account_id, 'refund_failed', refund.quantity, refund.id);
  END IF;
  RETURN _status;
END;
$$;

CREATE FUNCTION public.credit_orders_json(_account_id uuid, _paid_only boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'receipt_number', o.receipt_number, 'quantity', o.quantity,
    'amount_paise', o.amount_paise, 'coupon_code', o.coupon_code, 'created_at', o.created_at, 'paid_at', o.paid_at,
    'payment_id', o.provider_payment_id, 'problem', o.last_problem,
    'refunds', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'quantity', r.quantity, 'amount_paise', r.amount_paise,
      'status', r.status, 'created_at', r.created_at) ORDER BY r.created_at) FROM public.certificate_credit_refunds AS r WHERE r.order_id = o.id), '[]'::jsonb)
  ) ORDER BY o.created_at DESC), '[]'::jsonb)
  FROM (SELECT * FROM public.certificate_credit_orders AS c WHERE c.account_id = _account_id
    AND (NOT _paid_only OR c.paid_at IS NOT NULL) ORDER BY c.created_at DESC LIMIT 50) AS o;
$$;
CREATE FUNCTION public.list_my_credit_orders()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.credit_orders_json(auth.uid(), true);
$$;

REVOKE ALL ON FUNCTION public.is_support(uuid), public.am_i_support(), public.require_support(),
  public.note_payment_problem(text, text), public.begin_credit_refund(uuid, integer, text),
  public.record_credit_refund(text, text, integer, text, uuid), public.credit_orders_json(uuid, boolean),
  public.list_my_credit_orders()
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.am_i_support(), public.begin_credit_refund(uuid, integer, text),
  public.list_my_credit_orders() TO authenticated;
GRANT EXECUTE ON FUNCTION public.note_payment_problem(text, text),
  public.record_credit_refund(text, text, integer, text, uuid), public.settle_certificate_credit_order(text, text, integer) TO service_role;
