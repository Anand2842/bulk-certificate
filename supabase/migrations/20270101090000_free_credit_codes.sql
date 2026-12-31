-- Codes that give one pack of credits without a payment. The plan follows from the size of the pack,
-- as it does for a purchase. The codes themselves are never written here: this repository is public.
CREATE TABLE public.free_credit_codes (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z0-9_-]{3,32}$'),
  quantity integer NOT NULL CHECK (quantity IN (100, 500, 2000)),
  max_uses integer NOT NULL CHECK (max_uses BETWEEN 1 AND 1000),
  ends_at timestamptz NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.free_credit_code_uses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL REFERENCES public.free_credit_codes(code),
  account_id uuid REFERENCES auth.users(id) ON DELETE SET NULL, -- a deleted account still counts towards the limit
  used_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (code, account_id)
);
CREATE INDEX free_credit_code_uses_account_idx ON public.free_credit_code_uses(account_id);
ALTER TABLE public.free_credit_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.free_credit_code_uses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.free_credit_codes, public.free_credit_code_uses FROM PUBLIC, anon, authenticated, service_role;

ALTER TABLE public.certificate_credit_entries DROP CONSTRAINT certificate_credit_entries_reason_check;
ALTER TABLE public.certificate_credit_entries ADD CONSTRAINT certificate_credit_entries_reason_check
  CHECK (reason IN ('issue', 'print', 'extend', 'purchase', 'refund', 'refund_failed', 'support', 'free_code'));

-- The largest pack the organisation's owner has bought and not had fully refunded, or was given with a code.
CREATE OR REPLACE FUNCTION public.organization_plan(_organization_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(
    (SELECT p.plan FROM public.account_plans AS p WHERE p.account_id = o.owner_id),
    (SELECT CASE WHEN max(packs.quantity) >= 2000 THEN 'institute' WHEN max(packs.quantity) >= 500 THEN 'growth'
        WHEN max(packs.quantity) >= 100 THEN 'starter' END
      FROM (
        SELECT c.quantity FROM public.certificate_credit_orders AS c
        WHERE c.account_id = o.owner_id AND c.paid_at IS NOT NULL
          AND c.amount_paise > coalesce((SELECT sum(r.amount_paise) FROM public.certificate_credit_refunds AS r
            WHERE r.order_id = c.id AND r.status <> 'failed'), 0)
        UNION ALL
        SELECT f.quantity FROM public.free_credit_code_uses AS u JOIN public.free_credit_codes AS f ON f.code = u.code
        WHERE u.account_id = o.owner_id
      ) AS packs),
    'free')
  FROM public.organizations AS o WHERE o.id = _organization_id;
$$;

-- Returns the credits added, or NULL when this is not a free credit code, so the page can try it as a discount.
CREATE FUNCTION public.redeem_free_credit_code(_code text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  account uuid := auth.uid();
  offer public.free_credit_codes;
  used uuid;
BEGIN
  IF account IS NULL THEN RAISE EXCEPTION 'Sign in to use a code' USING ERRCODE = '42501'; END IF;
  -- Holding the row makes two people wait for each other over the last use.
  SELECT * INTO offer FROM public.free_credit_codes WHERE code = upper(btrim(_code)) FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM public.free_credit_code_uses AS u WHERE u.code = offer.code AND u.account_id = account) THEN
    RAISE EXCEPTION 'You have already used this code' USING ERRCODE = 'PT409';
  END IF;
  IF NOT offer.enabled OR offer.ends_at <= now()
    OR (SELECT count(*) FROM public.free_credit_code_uses AS u WHERE u.code = offer.code) >= offer.max_uses THEN
    RAISE EXCEPTION 'This code has ended' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public.free_credit_code_uses (code, account_id) VALUES (offer.code, account) RETURNING id INTO used;
  INSERT INTO public.certificate_credit_accounts (account_id) VALUES (account) ON CONFLICT DO NOTHING;
  UPDATE public.certificate_credit_accounts SET balance = balance + offer.quantity WHERE account_id = account;
  INSERT INTO public.certificate_credit_entries (account_id, reason, paid_change, reference_id)
  VALUES (account, 'free_code', offer.quantity, used);
  RETURN offer.quantity;
END;
$$;

CREATE FUNCTION public.support_free_credit_codes()
RETURNS TABLE(code text, quantity integer, used integer, max_uses integer, ends_at timestamptz, enabled boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.require_support();
  RETURN QUERY SELECT f.code, f.quantity, (SELECT count(*)::integer FROM public.free_credit_code_uses AS u WHERE u.code = f.code),
    f.max_uses, f.ends_at, f.enabled FROM public.free_credit_codes AS f ORDER BY f.created_at DESC;
END;
$$;

-- Makes a code, or changes its limit, end date and on/off. Its size is fixed, because people's plans follow from it.
CREATE FUNCTION public.support_save_free_credit_code(_code text, _quantity integer, _max_uses integer, _ends_at timestamptz, _enabled boolean, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := public.require_support();
  name text := upper(btrim(_code));
BEGIN
  IF name !~ '^[A-Z0-9_-]{3,32}$' OR _quantity NOT IN (100, 500, 2000) OR _max_uses NOT BETWEEN 1 AND 1000 OR _ends_at IS NULL
    OR name IS NULL OR _quantity IS NULL OR _max_uses IS NULL OR _enabled IS NULL THEN
    RAISE EXCEPTION 'Use 3 to 32 letters or numbers, a pack size, 1 to 1,000 uses and an end date' USING ERRCODE = 'PT400';
  END IF;
  IF EXISTS (SELECT 1 FROM public.certificate_coupons AS c WHERE c.code = name) THEN
    RAISE EXCEPTION 'A discount already uses this code' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public.free_credit_codes AS f (code, quantity, max_uses, ends_at, enabled) VALUES (name, _quantity, _max_uses, _ends_at, _enabled)
  ON CONFLICT (code) DO UPDATE SET max_uses = _max_uses, ends_at = _ends_at, enabled = _enabled WHERE f.quantity = _quantity;
  IF NOT FOUND THEN RAISE EXCEPTION 'The size of a code cannot change. Make a new one' USING ERRCODE = 'PT409'; END IF;
  INSERT INTO public.support_actions (actor_id, action, detail, reason) VALUES (actor, 'save_free_credit_code',
    jsonb_build_object('code', name, 'quantity', _quantity, 'max_uses', _max_uses, 'ends_at', _ends_at, 'enabled', _enabled), _reason);
END;
$$;

REVOKE ALL ON FUNCTION public.redeem_free_credit_code(text), public.support_free_credit_codes(),
  public.support_save_free_credit_code(text, integer, integer, timestamptz, boolean, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.redeem_free_credit_code(text), public.support_free_credit_codes(),
  public.support_save_free_credit_code(text, integer, integer, timestamptz, boolean, text) TO authenticated;
