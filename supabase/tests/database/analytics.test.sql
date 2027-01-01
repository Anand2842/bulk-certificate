BEGIN;
DO $$
DECLARE a uuid := t.person('a@numbers.in'); b uuid := t.person('b@numbers.in'); org uuid; other uuid; batch uuid; c uuid[]; got jsonb; offer uuid; started timestamptz; took interval; big uuid; day date := (now() AT TIME ZONE 'Asia/Kolkata')::date; made uuid;
BEGIN
  org := t.org(a, 'Number Institute'); other := t.org(b, 'Other Institute'); PERFORM t.login(b); PERFORM t.issue(other, 3); INSERT INTO public.certificate_verifications (certificate_id) SELECT id FROM public.certificates WHERE organization_id = other;
  PERFORM t.login(a); batch := t.issue(org, 10); SELECT array_agg(id ORDER BY serial_number) INTO c FROM public.certificates WHERE batch_id = batch;
  INSERT INTO public.certificate_verifications (certificate_id, event_type, platform) VALUES (c[1], 'share', 'whatsapp'), (c[1], 'share', 'whatsapp'), (c[2], 'linkedin', NULL), (c[1], 'certificate_view', NULL), (c[2], 'certificate_view', NULL), (c[3], 'certificate_download', NULL);
  INSERT INTO public.certificate_verifications (certificate_id, event_type, typed, device, city, region, visitor) VALUES (c[1], 'verification', false, 'phone', 'Pune', 'Maharashtra', 'v1'), (c[1], 'verification', false, 'phone', 'Pune', 'Maharashtra', 'v1'),
    (c[1], 'verification', true, 'computer', 'Pune', 'Maharashtra', 'v2'), (c[4], 'verification', NULL, NULL, 'Wai', 'Maharashtra', NULL);
  INSERT INTO public.certificate_emails (certificate_id, organization_id, batch_id, email, status) SELECT c[n], org, batch, n || '@n.in', CASE WHEN n = 5 THEN 'bounced' ELSE 'delivered' END FROM generate_series(1, 5) AS n;
  INSERT INTO public.scan_offers (organization_id, kind, headline, action, status, spend_paise, headline_b) VALUES (org, 'course', 'Tally', 'form', 'live', 50000, 'Tally in 3 months') RETURNING id INTO offer;
  INSERT INTO public.scan_offer_events (organization_id, offer_id, certificate_id, event, variant) VALUES (org, offer, c[1], 'shown', 'a'), (org, offer, c[4], 'shown', 'b'), (org, offer, c[1], 'pressed', 'a'), (org, NULL, c[4], 'shown', NULL);
  INSERT INTO public.scan_leads (organization_id, offer_id, certificate_id, name, phone, consent, status) VALUES (org, offer, c[1], 'A', '919876543210', 'y', 'admitted'), (org, offer, c[1], 'B', '919876543211', 'y', 'new');

  UPDATE auth.users SET raw_user_meta_data = jsonb_build_object('utm_source', 'certificate', 'utm_campaign', c[4]), email_confirmed_at = now() WHERE id = b;
  -- Free sees three numbers, whatever it asks for.
  PERFORM t.is(public.get_certificate_journey(org)::text, '{"full": false, "scans": 4, "issued": 10, "shares": 3}', 'free'); PERFORM t.fails(format('SELECT public.get_top_sharers(%L)', org), 'PT403');
  PERFORM t.login(b); PERFORM t.fails(format('SELECT public.get_certificate_journey(%L)', org), '42501'); PERFORM t.fails(format('SELECT public.get_top_sharers(%L)', org), '42501'); PERFORM t.fails(format('SELECT public.get_offer_results(%L)', offer), '42501'); PERFORM t.login(a);
  INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'growth');

  -- Every number equals a count of the raw events.
  got := public.get_certificate_journey(org);
  PERFORM t.is((SELECT string_agg(got->>u.k, ',' ORDER BY n) FROM unnest(ARRAY['issued', 'delivered', 'opened', 'downloaded', 'shared', 'checked', 'shown', 'pressed', 'leads', 'admitted', 'shares', 'scans']) WITH ORDINALITY AS u(k, n)), '10,4,2,1,2,2,2,1,2,1,3,4', 'the journey');
  PERFORM t.is(got->'platforms', '{"whatsapp": 2, "linkedin_profile": 1}'::jsonb, 'platforms'); PERFORM t.is(got->'devices', '{"phone": 2, "computer": 1, "not_known": 1}'::jsonb, 'devices');
  PERFORM t.is(got->'scan_kinds', '{"typed": 1, "visitors": 2, "not_known": 1, "qr_or_link": 2, "visitors_not_known": 1}'::jsonb, 'kinds of check');
  PERFORM t.is(got->'places'->0->>'city', 'Pune', 'a place with three checks'); PERFORM t.is(got->'places'->1, '{"city": null, "checks": 1, "region": null}'::jsonb, 'a place with one check is not named');
  PERFORM t.is(got->'emails', '{"sent": 5, "opened": 0, "delivered": 4, "not_delivered": 1}'::jsonb, 'emails'); PERFORM t.is(got->'introductions'->>'shown', '1', 'introductions'); PERFORM t.is(got->'introductions', '{"shown": 1, "joined": null, "pressed": 0}'::jsonb, 'one institute joined from it, which is too few to say');
  PERFORM t.is(got->'courses', '["Tally"]'::jsonb, 'courses'); PERFORM t.is(got::text LIKE '%Person%' OR got::text LIKE '%98765%', false, 'no personal details');
  PERFORM t.is(public.get_certificate_journey(org, NULL, 'Other')->>'issued', '0', 'course filter'); PERFORM t.is(public.get_certificate_journey(org, batch, 'Tally', NULL, day, day)->>'scans', '4', 'all filters'); PERFORM t.is(public.get_certificate_journey(org, NULL, NULL, NULL, day + 1)->>'issued', '0', 'dates');
  PERFORM t.is(public.get_certificate_journey(org, (SELECT id FROM public.certificate_batches WHERE organization_id = other))->>'issued', '0', 'another workspace''s batch');
  PERFORM t.is((SELECT string_agg(shares || '/' || checks || '/' || leads, ',') FROM public.get_top_sharers(org)), '2/3/2', 'top sharers');

  -- A small comparison has no winner. A clear one does.
  got := public.get_offer_results(offer); PERFORM t.is(got->>'winner', NULL, 'too few'); PERFORM t.is(got->>'enough', 'false', 'and it says so'); PERFORM t.is(got->>'cost_per_lead_paise', '25000', 'cost of an enquiry');
  UPDATE public.account_plans SET plan = 'institute' WHERE account_id = a; INSERT INTO public.certificate_credit_accounts (account_id, balance) VALUES (a, 3000) ON CONFLICT (account_id) DO UPDATE SET balance = 3000;
  big := t.issue(org, 2000); started := clock_timestamp();
  INSERT INTO public.scan_offer_events (organization_id, offer_id, certificate_id, event, variant) SELECT org, offer, id, 'shown', CASE WHEN row_number() OVER (ORDER BY id) % 2 = 0 THEN 'a' ELSE 'b' END FROM public.certificates WHERE batch_id = big;
  INSERT INTO public.scan_leads (organization_id, offer_id, certificate_id, name, phone, consent, variant) SELECT org, offer, e.certificate_id, 'x', '919876500000', 'y', 'b' FROM public.scan_offer_events AS e WHERE e.offer_id = offer AND e.variant = 'b' AND e.certificate_id <> c[4] LIMIT 40;
  PERFORM t.is(public.get_offer_results(offer)->>'winner', 'b', 'a clear winner');
  INSERT INTO public.certificate_verifications (certificate_id, event_type, device, city, region, visitor) SELECT id, 'verification', 'phone', 'Pune', 'Maharashtra', n::text FROM public.certificates, generate_series(1, 20) AS n WHERE batch_id = big;
  started := clock_timestamp(); PERFORM public.get_certificate_journey(org); took := clock_timestamp() - started;
  RAISE WARNING 'Journey for 2,000 certificates and 40,000 checks: %', took; PERFORM t.is(took < coalesce(nullif(current_setting('qertiva.slowest', true), ''), '1 second')::interval, true, 'fast enough for 2,000 certificates and 40,000 checks');
  INSERT INTO public.support_staff (user_id) VALUES (a); started := clock_timestamp(); PERFORM public.support_scoreboard(30); took := clock_timestamp() - started;
  RAISE WARNING 'Support totals for the same: %', took; PERFORM t.is(took < coalesce(nullif(current_setting('qertiva.slowest', true), ''), '1 second')::interval, true, 'the Support totals too'); DELETE FROM public.support_staff WHERE user_id = a;

  -- Comparisons and benchmarks.
  PERFORM t.fails(format('SELECT public.compare_certificates(%L, ''batch'')', org), 'PT403'); UPDATE public.feature_switches SET enabled = true WHERE name IN ('comparisons', 'alerts', 'email_automations');
  PERFORM t.is(jsonb_array_length(public.compare_certificates(org, 'batch')), 2, 'batches'); PERFORM t.is(public.compare_certificates(org, 'course')->0->>'issued', '2010', 'courses'); PERFORM t.is(public.compare_certificates(org, 'branch')->0->>'name', 'Not given', 'branches');
  UPDATE public.account_plans SET plan = 'growth' WHERE account_id = a; PERFORM t.fails(format('SELECT public.compare_certificates(%L, ''branch'')', org), 'PT403');
  PERFORM t.is(public.get_benchmark(org), NULL::jsonb, 'no benchmark until someone sets the number'); UPDATE public.product_settings SET benchmark_min_organizations = 5; PERFORM t.is(public.get_benchmark(org), NULL::jsonb, 'nor with too few organisations');

  -- Alerts, once.
  PERFORM t.is(public.run_alerts(), 0, 'a first busy day is not unusual'); INSERT INTO public.certificate_verifications (certificate_id, verified_at) VALUES (c[1], now() - interval '8 days');
  started := clock_timestamp(); PERFORM t.is(public.run_alerts(), 1, 'checks went up'); took := clock_timestamp() - started;
  RAISE WARNING 'Alerts for the same: %', took; PERFORM t.is(took < coalesce(nullif(current_setting('qertiva.slowest', true), ''), '1 second')::interval, true, 'alerts run every minute, so they must be quick'); PERFORM t.is(public.run_alerts(), 0, 'not twice'); PERFORM t.is((SELECT data->>'usual' FROM public.issuer_emails WHERE kind = 'scan_spike' AND organization_id = org), '0', 'what is usual');
  UPDATE public.certificate_emails SET status = 'bounced' WHERE batch_id = batch AND email IN ('1@n.in', '2@n.in'); PERFORM t.is(public.run_alerts(), 1, 'emails did not arrive'); PERFORM t.is(public.run_alerts(), 0, 'once for a batch');

  -- The report: three numbers and one action.
  got := public.report_facts(org, day, day);
  PERFORM t.is(got->>'issued' || ',' || (got->>'scans') || ',' || (got->>'leads'), '2010,40004,42', 'report numbers'); PERFORM t.is(got->>'action' LIKE '%contact the 41 people%', true, 'the most urgent action');
  PERFORM t.fails(format('SELECT public.save_email_settings(%L, ''{"weekly_report":true}'')', org), 'PT403');
END $$;
SET LOCAL ROLE authenticated;
SELECT t.fails('SELECT * FROM public.report_events', '42501'), t.fails('SELECT public.certificate_journey(gen_random_uuid(), NULL, NULL, NULL, NULL, NULL)', '42501'), t.fails('SELECT public.queue_reports()', '42501');
ROLLBACK;
