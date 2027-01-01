-- What bought credits do from payment to refund, and that a failure never uses any.
BEGIN;
-- A paid order for one pack, as checkout and the webhook leave it.
CREATE FUNCTION t.buy(_account uuid, _quantity integer, _amount integer, _key text, _days_ago numeric DEFAULT 0) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE o uuid;
BEGIN
  INSERT INTO public.certificate_credit_orders (account_id, quantity, amount_paise, provider_order_id) VALUES (_account, _quantity, _amount, 'order_' || _key) RETURNING id INTO o;
  PERFORM public.settle_certificate_credit_order('order_' || _key, 'pay_' || _key, _amount);
  UPDATE public.certificate_credit_orders SET paid_at = now() - _days_ago * interval '1 day' WHERE id = o;
  RETURN o;
END;
$$;
CREATE FUNCTION t.paid(_account uuid) RETURNS integer LANGUAGE sql AS $$ SELECT coalesce((SELECT balance FROM public.certificate_credit_accounts WHERE account_id = _account), 0); $$;
CREATE FUNCTION t.refund(_order uuid, _quantity integer, _key text, _late boolean DEFAULT false) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE r jsonb := public.begin_credit_refund(_order, _quantity, 'Asked by email', _late);
BEGIN
  PERFORM public.record_credit_refund(r->>'payment_id', 'rfnd_' || _key, (r->>'amount_paise')::int, 'processed', (r->>'id')::uuid);
  RETURN (r->>'amount_paise')::int;
END;
$$;

-- For every pack at both prices: paid once, used free-first, refunded for what is left, at the price paid.
DO $$
DECLARE staff uuid := t.person('staff@credits.in'); a uuid; org uuid; o uuid; pack record; again integer;
BEGIN
  INSERT INTO public.support_staff (user_id) VALUES (staff);
  FOR pack IN SELECT *, quantity || '_' || amount AS key FROM (VALUES (100, 99900), (100, 49900), (500, 399900), (500, 199900), (2000, 1199900), (2000, 599900)) AS p(quantity, amount) LOOP
    a := t.person('head@pack' || pack.key || '.in'); org := t.org(a, 'Pack ' || pack.key);
    o := t.buy(a, pack.quantity, pack.amount, pack.key);
    FOR again IN 1..3 LOOP PERFORM public.settle_certificate_credit_order('order_' || pack.key, 'pay_' || pack.key, pack.amount); END LOOP;
    PERFORM t.is(t.paid(a), pack.quantity, pack.key || ': four notices, credits added once');
    PERFORM t.login(a);
    PERFORM t.issue(org, 100);
    PERFORM t.is(t.paid(a), pack.quantity, pack.key || ': the free 100 go first');
    PERFORM t.issue(org, 40);
    PERFORM t.is(t.paid(a), pack.quantity - 40, pack.key || ': then one paid credit each');
    PERFORM t.login(staff);
    PERFORM t.fails(format('SELECT public.begin_credit_refund(%L, %s, ''Asked by email'')', o, pack.quantity - 39), 'PT409');
    PERFORM t.is(t.refund(o, pack.quantity - 40, pack.key), round(pack.amount * (pack.quantity - 40)::numeric / pack.quantity)::integer, pack.key || ': unused share of the price paid');
    PERFORM t.is(t.paid(a), 0, pack.key || ': refunded credits are gone');
    PERFORM t.fails(format('SELECT public.begin_credit_refund(%L, 1, ''Used ones too'')', o), 'PT409');
    PERFORM t.is((SELECT count(*)::int FROM public.certificates WHERE organization_id = org AND status = 'active'), 140, pack.key || ': issued certificates are untouched');
  END LOOP;
END $$;

-- The 7 days. After them support has to confirm that the customer asked in time, or that the fault was ours.
DO $$
DECLARE staff uuid; a uuid := t.person('head@week.in'); org uuid; o uuid;
BEGIN
  SELECT user_id INTO staff FROM public.support_staff LIMIT 1; org := t.org(a, 'Week Institute'); PERFORM t.login(staff);
  o := t.buy(a, 100, 49900, 'week', 6.999);
  PERFORM t.is(t.refund(o, 50, 'week1'), 24950, 'on the seventh day');
  UPDATE public.certificate_credit_orders SET paid_at = now() - interval '7 days 1 second' WHERE id = o;
  PERFORM t.fails(format('SELECT public.begin_credit_refund(%L, 50, ''Too late'')', o), 'PT409');
  PERFORM t.is(t.paid(a), 50, 'a refused refund takes no credits');
  PERFORM t.is(t.refund(o, 50, 'week2', true), 24950, 'asked in time, paid later');
  PERFORM t.is((SELECT count(*)::int FROM public.support_actions WHERE detail->>'order_id' = o::text AND detail->>'after_7_days' = 'true'), 1, 'only the late one is recorded as late');
  PERFORM t.is((SELECT sum(amount_paise)::int FROM public.certificate_credit_refunds WHERE order_id = o), 49900, 'never more than was paid');
END $$;

-- Several packs. The oldest credits are used first, so a used pack cannot be refunded with a later one's credits.
DO $$
DECLARE staff uuid; a uuid := t.person('head@twice.in'); org uuid; dear uuid; cheap uuid;
BEGIN
  SELECT user_id INTO staff FROM public.support_staff LIMIT 1; org := t.org(a, 'Twice Institute');
  dear := t.buy(a, 100, 99900, 'dear', 2);
  PERFORM t.login(a); PERFORM t.issue(org, 100); PERFORM t.issue(org, 70);
  cheap := t.buy(a, 100, 49900, 'cheap');
  PERFORM t.is(t.paid(a), 130, 'packs add up');
  PERFORM t.login(staff);
  PERFORM t.fails(format('SELECT public.begin_credit_refund(%L, 31, ''First pack'')', dear), 'PT409');
  PERFORM t.is(t.refund(cheap, 100, 'cheap'), 49900, 'the untouched second pack, in full');
  PERFORM t.is(t.refund(dear, 30, 'dear'), 29970, 'what is left of the first');
  PERFORM t.is(t.paid(a), 0, 'both settled');
  -- A pack bought after a refund starts fresh.
  cheap := t.buy(a, 100, 49900, 'third'); PERFORM t.login(a); PERFORM t.issue(org, 60); PERFORM t.login(staff);
  PERFORM t.fails(format('SELECT public.begin_credit_refund(%L, 41, ''Third pack'')', cheap), 'PT409');
  PERFORM t.is(t.refund(cheap, 40, 'third'), 19960, 'the rest of the third');

  -- Credits we gave away are never paid out as money.
  a := t.person('head@gift.in'); org := t.org(a, 'Gift Institute'); PERFORM t.login(a);
  dear := t.buy(a, 100, 99900, 'gift'); PERFORM t.issue(org, 100); PERFORM t.issue(org, 100); PERFORM t.login(staff);
  PERFORM public.support_adjust(org, 'paid', 100, 'Sorry for the trouble', gen_random_uuid());
  PERFORM t.fails(format('SELECT public.begin_credit_refund(%L, 1, ''Refund the gift'')', dear), 'PT409');
  PERFORM t.is(t.paid(a), 100, 'the gift stays');
END $$;

-- Whatever goes wrong while issuing, free and paid balances stay exactly as they were.
CREATE FUNCTION t.break_certificates() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'The server stopped' USING ERRCODE = 'P0001'; END; $$;
DO $$
DECLARE a uuid := t.person('head@fail.in'); org uuid; design uuid; before jsonb; entries integer; batch uuid; press uuid := gen_random_uuid(); proof uuid; job uuid; lease uuid := gen_random_uuid(); path text;
  rows_ text := '[{"template_id":"%1$s","recipient_name":"Asha","recipient_data":{}},{"template_id":"%1$s","recipient_name":"%2$s","recipient_data":{}}]';
  try text := 'SELECT public.issue_certificates(%L, ''Batch'', %L, jsonb_build_array(jsonb_build_object(''template_id'', %L, ''verification_fields'', ''[]''::jsonb, ''config'', ''{"fields":[],"width":842,"height":595,"organizationName":"Fail Institute"}''::jsonb)), gen_random_uuid())';
BEGIN
  org := t.org(a, 'Fail Institute'); PERFORM t.buy(a, 100, 49900, 'fail'); PERFORM t.login(a);
  PERFORM t.issue(org, 95);
  SELECT id INTO design FROM public.templates WHERE organization_id = org;
  before := public.get_certificate_usage(org); SELECT count(*) INTO entries FROM public.certificate_credit_entries;
  PERFORM t.is((before->>'free_left')::int, 5, '5 free'); PERFORM t.is((before->>'paid_left')::int, 100, '100 paid');

  PERFORM t.fails(format('SELECT t.issue(%L, 106)', org), 'PT402'); -- one more than there is
  PERFORM t.fails(format(try, org, format(rows_, design, ' '), design), 'P0001 23514 PT400'); -- a blank name in row 2
  PERFORM t.fails(format(try, org, format(rows_, gen_random_uuid(), 'Ravi'), design), 'P0001 42501 23503 PT400'); -- a design that is gone
  -- The server stops after the credits were taken and the records written, before they are saved.
  CREATE TRIGGER zz_break AFTER INSERT OR UPDATE ON public.certificates FOR EACH STATEMENT EXECUTE FUNCTION t.break_certificates();
  PERFORM t.fails(format('SELECT t.issue(%L, 20)', org), 'P0001');
  DROP TRIGGER zz_break ON public.certificates;

  -- Print Desk: a render that fails, then a release that is refused.
  INSERT INTO public.print_orders (id, organization_id, created_by, event_name, organizer, vendor_name, title, event_date, due_date, paper, stock, quote, artwork_path, safe_mm, name_y, name_size, name_color, roster, status)
  VALUES (press, org, a, 'Fest', 'Fail Institute', 'Press', 'Winner', current_date, current_date, 'a4', '300 gsm', '-', 'x', 10, 40, 30, '#000000', '[]', 'approved');
  INSERT INTO public.print_proofs (order_id, version, snapshot, print_rows, sample_path, sample_signature, expires_at, status)
  VALUES (press, 1, '[]', '[{"attendee_id":"1","recipient_name":"Asha","serial_number":"QRT-FAIL-1","verification_token":"fail-token-1"}]', 'x', 'x', now() + interval '1 day', 'approved') RETURNING id INTO proof;
  job := public.queue_print_generation(press, (SELECT revision FROM public.print_orders WHERE id = press), proof);
  UPDATE public.print_generation_jobs SET status = 'rendering', attempts = 3, lease_token = lease, lease_until = now() + interval '5 minutes' WHERE id = job;
  PERFORM t.is(public.fail_print_generation(job, lease, 'render', true), true, 'the render fails for good');
  PERFORM t.is((SELECT status FROM public.print_generation_jobs WHERE id = job), 'failed', 'the job says so');
  PERFORM t.fails(format('SELECT public.commit_print_release(%L, (SELECT revision FROM public.print_orders WHERE id = %L), %L, %L, %L)', press, press, proof, org || '/' || press || '/press/missing.pdf', a), 'P0001');

  PERFORM t.is(public.get_certificate_usage(org), before, 'nothing used by any failure');
  PERFORM t.is((SELECT count(*)::int FROM public.certificate_credit_entries), entries, 'and nothing in the history');
  PERFORM t.is((SELECT count(*)::int FROM public.certificates WHERE organization_id = org), 95, 'no half-issued batch');

  -- The same batch then goes through, and uses 5 free and 15 paid.
  PERFORM t.issue(org, 20);
  PERFORM t.is((public.get_certificate_usage(org)->>'free_left')::int, 0, 'the last free ones first');
  PERFORM t.is((public.get_certificate_usage(org)->>'paid_left')::int, 85, 'then paid credits');
  -- A new year brings the free ones back and leaves the paid ones alone.
  UPDATE public.free_allowances SET started_at = now() - interval '1 year 1 day' WHERE allowance_key = 'domain:fail.in';
  PERFORM t.is((public.get_certificate_usage(org)->>'free_left')::int, 100, 'free balance resets');
  PERFORM t.is((public.get_certificate_usage(org)->>'paid_left')::int, 85, 'paid balance stays');
END $$;
ROLLBACK;
