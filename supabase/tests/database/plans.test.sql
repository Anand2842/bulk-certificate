BEGIN;
DO $$
DECLARE a uuid := t.person('owner@plan.in'); staff uuid := t.person('help@qertiva.in'); outsider uuid := t.person('else@other.in'); org uuid; batch uuid; second uuid;
  cert public.certificates; small uuid; big uuid; press uuid := gen_random_uuid(); report jsonb; month date := (now() AT TIME ZONE 'Asia/Kolkata')::date; n integer;
BEGIN
  org := t.org(a, 'Plan Academy'); PERFORM t.login(a); batch := t.issue(org, 10, NULL, gen_random_uuid(), 'person%s@else.in');
  PERFORM t.is(public.get_certificate_usage(org)->>'plan', 'free', 'starts on Free');
  PERFORM t.is((SELECT render_config->'showQertiva' FROM public.certificate_batch_designs WHERE batch_id = batch), 'true'::jsonb, 'Free PDFs carry the name');
  SELECT * INTO cert FROM public.certificates WHERE batch_id = batch ORDER BY recipient_name LIMIT 1;
  PERFORM t.is((SELECT show_qertiva FROM public.get_certificate_verification_page(cert.verification_token)), true, 'Free page');
  PERFORM t.is(public.get_recipient_certificate(cert.recipient_token)->'show_qertiva', 'true'::jsonb, 'Free recipient page');

  -- Issue 10, three scans, two downloads, one of everything else.
  FOR n IN 1..3 LOOP INSERT INTO public.certificate_verifications (certificate_id, event_type) VALUES (cert.id, 'verification'); END LOOP;
  FOR n IN 1..2 LOOP INSERT INTO public.certificate_verifications (certificate_id, event_type) VALUES (cert.id, 'certificate_download'); END LOOP;
  INSERT INTO public.certificate_verifications (certificate_id, event_type) VALUES (cert.id, 'certificate_view'), (cert.id, 'linkedin'), (cert.id, 'issuer_cta_click');

  -- Free sees issued and scans, and nothing more on any route.
  PERFORM t.is(public.get_engagement('batch', batch), '{"issued":10,"scans":3,"shares":1}'::jsonb, 'Free counts');
  PERFORM t.fails(format('SELECT public.get_verification_funnel(%L, 30)', org), 'PT403');
  PERFORM t.fails(format('SELECT public.get_monthly_report(%L, %L)', org, month), 'PT403');
  SET LOCAL ROLE authenticated;
  PERFORM t.is((SELECT string_agg(DISTINCT event_type, ',') FROM public.certificate_verifications), 'verification', 'Free reads scans only');
  RESET ROLE;

  -- WhatsApp is paid only.
  UPDATE public.certificates SET recipient_phone = '919876543210' WHERE id = cert.id;
  UPDATE public.feature_switches SET enabled = true WHERE name = 'whatsapp';
  INSERT INTO public.whatsapp_orders (organization_id, account_id, messages, amount_paise, paid_at) SELECT o.id, o.owner_id, 100, 3000, now() FROM public.organizations AS o WHERE o.id = cert.organization_id;
  PERFORM t.fails(format('SELECT public.queue_certificate_whatsapp(_certificate_id => %L, _consent => true)', cert.id), 'PT403');

  -- The email limit does nothing until it is set, then refuses the whole send with the numbers.
  UPDATE public.product_settings SET free_yearly_emails = 5;
  PERFORM t.fails(format('SELECT public.queue_certificate_emails(_batch_id => %L)', batch), 'PT403');
  PERFORM t.is((SELECT count(*)::int FROM public.certificate_emails WHERE batch_id = batch), 0, 'none queued');
  UPDATE public.product_settings SET free_yearly_emails = NULL;
  PERFORM public.queue_certificate_emails(_batch_id => batch);
  PERFORM t.is((SELECT bool_and((e->>'show_qertiva')::boolean) FROM jsonb_array_elements(public.claim_certificate_emails()->'emails') AS e), true, 'Free emails');

  -- An unpaid Growth order changes nothing. Starter pays for WhatsApp but keeps the name.
  INSERT INTO public.certificate_credit_orders (account_id, quantity, amount_paise) VALUES (a, 500, 199900) RETURNING id INTO big;
  INSERT INTO public.certificate_credit_orders (account_id, quantity, amount_paise, paid_at, provider_payment_id) VALUES (a, 100, 49900, now(), 'pay_s') RETURNING id INTO small;
  PERFORM t.is(public.organization_plan(org), 'starter', 'Starter');
  PERFORM public.queue_certificate_whatsapp(_certificate_id => cert.id, _consent => true);
  PERFORM t.fails(format('SELECT public.get_verification_funnel(%L, 30)', org), 'PT403');
  PERFORM t.is((SELECT show_qertiva FROM public.get_certificate_verification_page(cert.verification_token)), true, 'Starter page');

  -- Growth removes the name and opens the analytics.
  UPDATE public.certificate_credit_orders SET paid_at = now(), provider_payment_id = 'pay_g' WHERE id = big;
  PERFORM t.is(public.get_certificate_usage(org)->>'plan', 'growth', 'Growth');
  PERFORM t.is((SELECT show_qertiva FROM public.get_certificate_verification_page(cert.verification_token)), false, 'Growth page');
  PERFORM t.is(public.get_recipient_certificate(cert.recipient_token)->'show_qertiva', 'false'::jsonb, 'Growth recipient page');
  second := t.issue(org, 1);
  PERFORM t.is((SELECT render_config->'showQertiva' FROM public.certificate_batch_designs WHERE batch_id = second), 'false'::jsonb, 'Growth PDFs do not');
  PERFORM t.is((SELECT render_config->'showQertiva' FROM public.certificate_batch_designs WHERE batch_id = batch), 'true'::jsonb, 'PDFs already issued do not change');
  PERFORM t.is(public.get_engagement('batch', batch), '{"issued":10,"scans":3,"certificates_scanned":1,"views":1,"downloads":2,"shares":1}'::jsonb, 'Growth counts');
  PERFORM t.is((public.get_verification_funnel(org, 7)->>'scans')::int, 3, 'funnel');
  report := public.get_monthly_report(org, month);
  PERFORM t.is(report->'batches'->0, '{"name":"Batch","issued":10,"emails_delivered":0,"emails_not_delivered":0,"scans":3,"certificates_scanned":1,"opened":1,"downloads":2,"shares":1,"link_clicks":1}'::jsonb, 'monthly report agrees');
  PERFORM t.is(jsonb_array_length(public.get_monthly_report(org, (month - interval '2 months')::date)->'batches'), 0, 'an earlier month is empty');
  SET LOCAL ROLE authenticated;
  PERFORM t.is((SELECT count(DISTINCT event_type)::int FROM public.certificate_verifications), 5, 'Growth reads every event');
  RESET ROLE;
  PERFORM t.login(outsider);
  PERFORM t.fails(format('SELECT public.get_monthly_report(%L, %L)', org, month), '42501');
  PERFORM t.fails(format('SELECT public.support_set_plan(%L, ''enterprise'', ''because'', %L)', org, press), '42501');

  -- A full refund ends the plan. A partial one does not. Verification is unaffected.
  INSERT INTO public.certificate_credit_refunds (order_id, quantity, amount_paise, reason, status) VALUES (big, 250, 99950, 'half', 'processed');
  PERFORM t.is(public.organization_plan(org), 'growth', 'half refunded');
  INSERT INTO public.certificate_credit_refunds (order_id, quantity, amount_paise, reason, status) VALUES (big, 250, 99950, 'rest', 'processed');
  PERFORM t.is(public.organization_plan(org), 'starter', 'fully refunded');
  PERFORM t.is((SELECT status FROM public.get_certificate_verification_page(cert.verification_token)), 'active', 'still verifies');

  -- Support sets Enterprise, once per press, and can go back to what was bought.
  INSERT INTO public.support_staff (user_id) VALUES (staff); PERFORM t.login(staff);
  PERFORM public.support_set_plan(org, 'enterprise', 'Signed contract', press);
  PERFORM t.is(public.support_organization(org)->>'plan', 'enterprise', 'Enterprise');
  PERFORM public.support_set_plan(org, 'free', 'Signed contract', press);
  PERFORM t.is(public.organization_plan(org), 'enterprise', 'one press counts once');
  PERFORM t.fails(format('SELECT public.support_set_plan(%L, ''gold'', ''because'', gen_random_uuid())', org), '23514');
  PERFORM public.support_set_plan(org, NULL, 'Contract ended', gen_random_uuid());
  PERFORM t.is(public.organization_plan(org), 'starter', 'back to purchases');
END $$;
ROLLBACK;
