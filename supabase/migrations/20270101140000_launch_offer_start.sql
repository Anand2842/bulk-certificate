-- Full prices until the launch offer starts: 00:00 on 19 January 2027 in India, to the end of 18 February. During the offer coupons are refused: one discount at a time.
CREATE OR REPLACE FUNCTION public.quote_certificate_credits(_quantity integer, _coupon text DEFAULT NULL)
RETURNS TABLE(subtotal_paise integer, total_paise integer, discount_percent integer, coupon_code text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  -- src/lib/pricing.ts switches at the same moments.
  launch_offer boolean := now() >= '2027-01-19 00:00:00+05:30'::timestamptz AND now() < '2027-02-19 00:00:00+05:30'::timestamptz;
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
    IF launch_offer THEN
      RAISE EXCEPTION 'Coupons cannot be used with the launch offer. The 50%% off price already applies. Remove the coupon to continue.' USING ERRCODE = 'PT400';
    END IF;
  END IF;
  total_paise := subtotal_paise - subtotal_paise * discount_percent / 100;
  RETURN NEXT;
END;
$$;
