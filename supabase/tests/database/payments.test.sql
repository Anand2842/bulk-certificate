BEGIN;
DO $$
DECLARE buyer uuid := t.person('buyer@pay.in'); staff uuid := t.person('staff@qertiva.in'); org uuid; o uuid; r jsonb; refund uuid; entry record;
BEGIN
  org := t.org(buyer, 'Pay Institute');
  INSERT INTO public.support_staff (user_id) VALUES (staff);
  -- Prices are checked in the database. There is no Enterprise pack to discount.
  PERFORM t.fails(format('SELECT public.create_certificate_credit_order(%L, 100, NULL, 100)', buyer), 'PT409');
  PERFORM t.fails('SELECT * FROM public.quote_certificate_credits(10000)', 'PT400');
  IF now() < '2027-02-19 00:00+05:30' THEN
    FOR entry IN SELECT * FROM (VALUES (100, 99900), (500, 399900), (2000, 1199900)) AS p(quantity, full_price) LOOP
      PERFORM t.is((SELECT total_paise FROM public.quote_certificate_credits(entry.quantity)), (entry.full_price + 100) / 2 - 100, 'launch price ' || entry.quantity);
    END LOOP;
  END IF;

  SELECT public.create_certificate_credit_order(buyer, 100, NULL, (SELECT total_paise FROM public.quote_certificate_credits(100))) INTO o;
  UPDATE public.certificate_credit_orders SET provider_order_id = 'order_A', amount_paise = 49900 WHERE id = o;
  PERFORM t.fails('SELECT public.settle_certificate_credit_order(''order_A'', ''pay_A'', 100)', 'PT422');
  PERFORM t.is(public.settle_certificate_credit_order('order_A', 'pay_A', 49900), 200, 'free 100 plus bought 100');
  PERFORM t.is(public.settle_certificate_credit_order('order_A', 'pay_A', 49900), 200, 'webhook and browser together count once');
  PERFORM t.fails('SELECT public.settle_certificate_credit_order(''order_A'', ''pay_B'', 49900)', 'PT422');
  PERFORM t.login(buyer);
  PERFORM t.is(jsonb_array_length(public.list_my_credit_orders()), 1, 'receipt listed');
  PERFORM t.is((public.list_my_credit_orders()->0->>'receipt_number') IS NOT NULL, true, 'receipt number');

  -- Refunds: support only, unused credits only.
  PERFORM t.fails(format('SELECT public.begin_credit_refund(%L, 1, ''please'')', o), '42501');
  PERFORM t.issue(org, 100); PERFORM t.issue(org, 30);
  PERFORM t.login(staff);
  PERFORM t.fails(format('SELECT public.begin_credit_refund(%L, 71, ''Asked by phone'')', o), 'PT409');
  r := public.begin_credit_refund(o, 40, 'Asked by phone');
  PERFORM t.is((r->>'amount_paise')::int, 19960, 'share of the price');
  PERFORM t.is(public.begin_credit_refund(o, 40, 'Asked by phone')->>'id', r->>'id', 'a second press continues the same refund');
  PERFORM t.is(public.available_certificates(buyer), 30, 'credits leave first');
  PERFORM t.is(public.record_credit_refund('pay_A', 'rfnd_1', 19960, 'pending', (r->>'id')::uuid), 'pending', 'accepted');
  PERFORM t.is(public.record_credit_refund('pay_A', 'rfnd_1', 19960, 'failed'), 'failed', 'failed by webhook');
  PERFORM t.is(public.record_credit_refund('pay_A', 'rfnd_1', 19960, 'failed'), 'failed', 'repeated webhook');
  PERFORM t.is(public.available_certificates(buyer), 70, 'credits come back once');

  r := public.begin_credit_refund(o, 70, 'Second try');
  PERFORM t.is(public.record_credit_refund('pay_A', 'rfnd_2', 34930, 'processed'), 'processed', 'webhook before the API answer is stored');
  PERFORM t.is(public.available_certificates(buyer), 0, 'nothing left');
END $$;

-- The webhook can arrive before our own call has saved the refund's ID.
DO $$
DECLARE buyer uuid := t.person('b2@pay2.in'); staff uuid; o uuid; r jsonb;
BEGIN
  SELECT user_id INTO staff FROM public.support_staff LIMIT 1;
  INSERT INTO public.certificate_credit_orders (account_id, quantity, amount_paise, provider_order_id) VALUES (buyer, 100, 49900, 'order_B') RETURNING id INTO o;
  PERFORM public.settle_certificate_credit_order('order_B', 'pay_B', 49900);
  PERFORM t.login(staff); PERFORM t.org(buyer, 'Second Buyer');
  r := public.begin_credit_refund(o, 100, 'Changed their mind');
  PERFORM t.is(public.record_credit_refund('pay_B', 'rfnd_9', 49900, 'processed', (r->>'id')::uuid), 'processed', 'webhook first');
  PERFORM t.is(public.record_credit_refund('pay_B', 'rfnd_9', 49900, 'pending', (r->>'id')::uuid), 'processed', 'late answer changes nothing');
  PERFORM t.is((SELECT count(*)::int FROM public.certificate_credit_refunds WHERE order_id = o), 1, 'one refund');
  PERFORM t.is(public.available_certificates(buyer), 100, 'only the free ones remain');
  PERFORM t.is(public.record_credit_refund('pay_ZZZ', 'rfnd_0', 1, 'processed'), 'unknown_payment', 'someone else''s payment');
END $$;

-- A refund made in the Razorpay dashboard.
DO $$
DECLARE buyer uuid := t.person('b3@pay3.in'); o uuid;
BEGIN
  INSERT INTO public.certificate_credit_orders (account_id, quantity, amount_paise, provider_order_id) VALUES (buyer, 100, 49900, 'order_C') RETURNING id INTO o;
  PERFORM public.settle_certificate_credit_order('order_C', 'pay_C', 49900);
  PERFORM t.is(public.record_credit_refund('pay_C', 'rfnd_C', 24950, 'processed'), 'processed', 'dashboard refund');
  PERFORM t.is(public.record_credit_refund('pay_C', 'rfnd_C', 24950, 'processed'), 'processed', 'repeated');
  PERFORM t.is(public.available_certificates(buyer), 150, 'half the credits taken once');
END $$;
ROLLBACK;
