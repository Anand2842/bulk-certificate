CREATE TABLE public.certificate_coupons (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z0-9_-]{3,32}$'),
  discount_percent integer NOT NULL CHECK (discount_percent BETWEEN 1 AND 99),
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz,
  enabled boolean NOT NULL DEFAULT false,
  is_public boolean NOT NULL DEFAULT false,
  CHECK (ends_at IS NULL OR ends_at > starts_at)
);

CREATE TABLE public.certificate_credit_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES auth.users(id),
  quantity integer NOT NULL,
  amount_paise integer NOT NULL CHECK (amount_paise >= 100),
  coupon_code text REFERENCES public.certificate_coupons(code),
  provider_order_id text UNIQUE,
  provider_payment_id text UNIQUE,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((paid_at IS NULL) = (provider_payment_id IS NULL))
);

ALTER TABLE public.certificate_coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificate_credit_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.certificate_coupons, public.certificate_credit_orders FROM anon, authenticated;
GRANT SELECT, UPDATE ON public.certificate_credit_orders TO service_role;

CREATE FUNCTION public.my_certificate_credit_balance()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE WHEN auth.uid() IS NOT NULL THEN coalesce(
    (SELECT balance FROM public.certificate_credit_accounts WHERE account_id = auth.uid()), 50
  ) END;
$$;

REVOKE ALL ON FUNCTION public.my_certificate_credit_balance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_certificate_credit_balance() TO authenticated;

CREATE FUNCTION public.list_public_certificate_coupons()
RETURNS TABLE(code text, discount_percent integer, ends_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT c.code, c.discount_percent, c.ends_at FROM public.certificate_coupons AS c
  WHERE c.enabled AND c.is_public AND c.starts_at <= now() AND (c.ends_at IS NULL OR c.ends_at > now())
  ORDER BY c.code;
$$;

REVOKE ALL ON FUNCTION public.list_public_certificate_coupons() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_public_certificate_coupons() TO anon, authenticated;

CREATE FUNCTION public.quote_certificate_credits(_quantity integer, _coupon text DEFAULT NULL)
RETURNS TABLE(subtotal_paise integer, total_paise integer, discount_percent integer, coupon_code text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  subtotal_paise := CASE
    WHEN _quantity = 100 THEN 30000
    WHEN _quantity = 500 THEN 100000
    WHEN _quantity = 1000 THEN 150000
    WHEN _quantity BETWEEN 1001 AND 5000 THEN _quantity * 100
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

REVOKE ALL ON FUNCTION public.quote_certificate_credits(integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.quote_certificate_credits(integer, text) TO authenticated, service_role;

CREATE FUNCTION public.create_certificate_credit_order(
  _account_id uuid, _quantity integer, _coupon text, _expected_amount integer
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  quote record;
  order_id uuid;
BEGIN
  SELECT * INTO STRICT quote FROM public.quote_certificate_credits(_quantity, _coupon);
  IF quote.total_paise IS DISTINCT FROM _expected_amount THEN
    RAISE EXCEPTION 'Price changed. Refresh your quote.' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public.certificate_credit_orders (account_id, quantity, amount_paise, coupon_code)
  VALUES (_account_id, _quantity, quote.total_paise, quote.coupon_code)
  RETURNING id INTO order_id;
  RETURN order_id;
END;
$$;

CREATE FUNCTION public.settle_certificate_credit_order(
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
    VALUES (purchase.account_id, 50 + purchase.quantity)
    ON CONFLICT (account_id) DO UPDATE SET balance = wallet.balance + purchase.quantity;
  END IF;

  SELECT balance INTO STRICT new_balance FROM public.certificate_credit_accounts
  WHERE account_id = purchase.account_id;
  RETURN new_balance;
END;
$$;

REVOKE ALL ON FUNCTION public.create_certificate_credit_order(uuid, integer, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.settle_certificate_credit_order(text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_certificate_credit_order(uuid, integer, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_certificate_credit_order(text, text, integer) TO service_role;
