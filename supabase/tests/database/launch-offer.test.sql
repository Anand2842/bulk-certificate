-- The launch offer runs from 00:00 on 19 January to the end of 18 February 2027, Indian time.
-- src/lib/pricing.test.ts checks the same moments on the website.
BEGIN;
-- Runs the real price function as if it were another moment. ROLLBACK puts the clock back.
CREATE FUNCTION t.price_clock(_at timestamptz) RETURNS void LANGUAGE plpgsql AS $$
DECLARE source text := current_setting('t.quote_source');
BEGIN
  IF position('now()' IN source) = 0 THEN RAISE EXCEPTION 'The price function no longer reads now()'; END IF;
  EXECUTE replace(source, 'now()', quote_literal(_at) || '::timestamptz');
END;
$$;
SELECT set_config('t.quote_source', pg_get_functiondef('public.quote_certificate_credits(integer, text)'::regprocedure), true);
DO $$
DECLARE buyer uuid := t.person('buyer@offer.in'); moment record; pack record; price integer; other integer; o uuid;
BEGIN
  INSERT INTO public.certificate_coupons (code, discount_percent, enabled, starts_at) VALUES ('T-TEN', 10, true, '2026-12-01');
  FOR moment IN SELECT * FROM (VALUES
    ('2027-01-01 12:00+05:30'::timestamptz, false, 'weeks before'),
    ('2027-01-18 12:00+05:30', false, 'the day before'),
    ('2027-01-18 23:59:59.999+05:30', false, 'the last moment before'),
    ('2027-01-19 00:00+05:30', true, 'the first moment'),
    ('2027-01-19 12:00+05:30', true, 'the first day'),
    ('2027-02-18 12:00+05:30', true, 'the last day'),
    ('2027-02-18 23:59:59.999+05:30', true, 'the last moment'),
    ('2027-02-19 00:00+05:30', false, 'the first moment after'),
    ('2027-02-19 12:00+05:30', false, 'the day after')) AS m(at, offer, what)
  LOOP
    PERFORM t.price_clock(moment.at);
    FOR pack IN SELECT * FROM (VALUES (100, 99900, 49900), (500, 399900, 199900), (2000, 1199900, 599900)) AS p(quantity, full_price, offer_price) LOOP
      price := CASE WHEN moment.offer THEN pack.offer_price ELSE pack.full_price END;
      other := CASE WHEN moment.offer THEN pack.full_price ELSE pack.offer_price END;
      PERFORM t.is((SELECT total_paise FROM public.quote_certificate_credits(pack.quantity)), price, format('%s credits, %s', pack.quantity, moment.what));
      -- Checkout stores this price, and refuses the other one.
      o := public.create_certificate_credit_order(buyer, pack.quantity, NULL, price);
      PERFORM t.is((SELECT amount_paise FROM public.certificate_credit_orders WHERE id = o), price, format('order for %s, %s', pack.quantity, moment.what));
      PERFORM t.fails(format('SELECT public.create_certificate_credit_order(%L, %s, NULL, %s)', buyer, pack.quantity, other), 'PT409');

      -- One discount at a time: during the offer a coupon is refused, at the price check and at checkout.
      price := pack.full_price * 9 / 10;
      IF moment.offer THEN
        BEGIN
          PERFORM * FROM public.quote_certificate_credits(pack.quantity, 't-ten');
          RAISE EXCEPTION 'A coupon stacked on the offer, %', moment.what;
        EXCEPTION WHEN SQLSTATE 'PT400' THEN
          PERFORM t.is(SQLERRM, 'Coupons cannot be used with the launch offer. The 50% off price already applies. Remove the coupon to continue.', 'says why');
        END;
        PERFORM t.fails(format('SELECT public.create_certificate_credit_order(%L, %s, ''T-TEN'', %s)', buyer, pack.quantity, amount), 'PT400')
        FROM unnest(ARRAY[pack.offer_price, pack.offer_price * 9 / 10, price]) AS amount;
      ELSE
        PERFORM t.is((SELECT total_paise FROM public.quote_certificate_credits(pack.quantity, 't-ten')), price, format('%s credits with a coupon, %s', pack.quantity, moment.what));
        o := public.create_certificate_credit_order(buyer, pack.quantity, 'T-TEN', price);
        PERFORM t.is((SELECT coupon_code || ' ' || amount_paise FROM public.certificate_credit_orders WHERE id = o), 'T-TEN ' || price, 'the coupon comes off the full price once');
      END IF;
    END LOOP;
    PERFORM t.fails('SELECT * FROM public.quote_certificate_credits(100, ''T-NOPE'')', 'PT400');
    -- Enterprise has no pack, so it can never be bought at an offer price.
    PERFORM t.fails('SELECT * FROM public.quote_certificate_credits(10000)', 'PT400');
  END LOOP;
  -- The same buyer may buy launch packs again and again. Every one adds its credits and has its own receipt.
  PERFORM t.price_clock('2027-01-20 12:00+05:30'); buyer := t.person('again@offer.in');
  FOR pack IN SELECT * FROM (VALUES (1, 100, 49900), (2, 100, 49900), (3, 500, 199900), (4, 2000, 599900), (5, 2000, 599900)) AS p(n, quantity, offer_price) LOOP
    o := public.create_certificate_credit_order(buyer, pack.quantity, NULL, pack.offer_price);
    UPDATE public.certificate_credit_orders SET provider_order_id = 'order_again' || pack.n WHERE id = o;
    PERFORM public.settle_certificate_credit_order('order_again' || pack.n, 'pay_again' || pack.n, pack.offer_price);
  END LOOP;
  PERFORM t.is((SELECT balance FROM public.certificate_credit_accounts WHERE account_id = buyer), 4700, 'five launch packs add up');
  PERFORM t.is((SELECT count(DISTINCT receipt_number)::int FROM public.certificate_credit_orders WHERE account_id = buyer AND paid_at IS NOT NULL), 5, 'five receipts');
  PERFORM t.is((SELECT count(*)::int FROM public.certificate_credit_orders WHERE coupon_code IS NOT NULL AND amount_paise IN (44910, 179910, 539910)), 0, 'no order was ever discounted twice');
END $$;
ROLLBACK;
