BEGIN;
-- E2 to E5. Every number a customer sees in a report is counted again from the raw events.
CREATE FUNCTION pg_temp.events(_org uuid, _event text, _each boolean DEFAULT false) RETURNS integer LANGUAGE sql AS $$
  SELECT CASE WHEN _each THEN count(DISTINCT coalesce(certificate_id, print_issuance_id)) ELSE count(*) END::integer FROM public.analytics_events WHERE organization_id = _org AND event = ANY (string_to_array(_event, ','));
$$;
DO $$
DECLARE a uuid := t.person('a@reports.in'); b uuid := t.person('b@reports.in'); staff uuid := t.person('s@reports.in'); org uuid; other uuid; old_batch uuid; batch uuid; small uuid; c uuid[]; o uuid[]; offer uuid; job uuid := gen_random_uuid(); proof uuid;
  got jsonb; whole jsonb; facts jsonb; item record; by_ text; k text; n integer; lead uuid; letter uuid; mail jsonb; before jsonb;
  today date := (now() AT TIME ZONE 'Asia/Kolkata')::date; month_ date := date_trunc('month', today)::date; last_month date := (date_trunc('month', today) - interval '1 month')::date; older date := (date_trunc('month', today) - interval '3 months')::date;
BEGIN
  org := t.org(a, 'Report Institute'); other := t.org(b, 'Other Institute'); PERFORM t.login(a);
  INSERT INTO public.certificate_credit_accounts (account_id, balance) VALUES (a, 5000), (b, 5000) ON CONFLICT (account_id) DO UPDATE SET balance = 5000;
  batch := t.issue(org, 12); SELECT array_agg(id ORDER BY recipient_name) INTO c FROM public.certificates WHERE batch_id = batch;
  -- Two courses in three branches. One certificate says nothing about a branch.
  UPDATE public.certificates SET recipient_data = jsonb_build_object('course', CASE WHEN id = ANY (c[1:8]) THEN 'Tally' ELSE 'Java' END) || CASE WHEN id = ANY (c[1:5]) THEN '{"Branch":"Pune"}' WHEN id = ANY (c[6:11]) THEN '{"Centre":"Nashik"}' ELSE '{}' END::jsonb WHERE batch_id = batch;
  INSERT INTO public.print_orders (id, organization_id, created_by, event_name, organizer, vendor_name, title, event_date, due_date, paper, stock, quote, artwork_path, safe_mm, name_y, name_size, name_color, roster)
  VALUES (job, org, a, 'Fest', 'Reports', 'Press', 'Winner', current_date, current_date, 'a4', '-', '-', 'x', 10, 40, 30, '#000000', '[]');
  INSERT INTO public.print_proofs (order_id, version, snapshot, print_rows, sample_path, sample_signature, expires_at) VALUES (job, 1, '[]', '[]', 'x', 'x', now()) RETURNING id INTO proof;
  INSERT INTO public.print_issuances (organization_id, order_id, proof_id, page_index, attendee_id, recipient_name, serial_number, verification_token) SELECT org, job, proof, g, g, 'Printed', 'PRINT-R-' || g, 'print-r-' || g FROM generate_series(1, 2) AS g;
  PERFORM public.log_certificate_verification('print-r-1', 'phone', false); PERFORM public.log_certificate_verification('print-r-1', 'phone', true);

  -- Messages: delivered, delivered then opened, delivered then reported as spam, delivered then bounced, bounced, and still on its way.
  INSERT INTO public.certificate_emails (certificate_id, organization_id, batch_id, email, status) SELECT c[g], org, batch, g || '@r.in', 'sent' FROM generate_series(1, 6) AS g;
  UPDATE public.certificate_emails SET status = 'delivered' WHERE batch_id = batch AND email IN ('1@r.in', '2@r.in', '3@r.in', '4@r.in'); UPDATE public.certificate_emails SET opened_at = now() WHERE batch_id = batch AND email = '2@r.in';
  UPDATE public.certificate_emails SET status = 'complained' WHERE batch_id = batch AND email = '3@r.in'; UPDATE public.certificate_emails SET status = 'bounced' WHERE batch_id = batch AND email IN ('4@r.in', '5@r.in');
  INSERT INTO public.certificate_verifications (certificate_id, event_type, platform) VALUES (c[1], 'certificate_view', NULL), (c[2], 'certificate_view', NULL), (c[2], 'certificate_view', NULL), (c[9], 'certificate_view', NULL), (c[2], 'certificate_download', NULL),
    (c[1], 'share', 'whatsapp'), (c[1], 'share', 'linkedin_post'), (c[2], 'linkedin', NULL), (c[9], 'share', 'whatsapp');
  INSERT INTO public.certificate_verifications (certificate_id, event_type, typed, device, city, region, visitor) VALUES (c[1], 'verification', false, 'phone', 'Pune', 'Maharashtra', 'v1'), (c[1], 'verification', false, 'phone', 'Pune', 'Maharashtra', 'v1'), (c[1], 'verification', false, 'computer', 'Pune', 'Maharashtra', 'v2'),
    (c[2], 'verification', true, 'phone', 'Wai', 'Maharashtra', 'v1'), (c[9], 'verification', NULL, NULL, NULL, NULL, NULL), (c[12], 'verification', false, 'phone', NULL, NULL, 'v3');
  INSERT INTO public.scan_offers (organization_id, kind, headline, action, status) VALUES (org, 'course', 'Advanced Tally', 'form', 'live') RETURNING id INTO offer;
  INSERT INTO public.scan_offer_events (organization_id, offer_id, certificate_id, event) VALUES (org, offer, c[1], 'shown'), (org, offer, c[1], 'shown'), (org, offer, c[2], 'shown'), (org, offer, c[9], 'shown'), (org, offer, c[1], 'pressed'), (org, offer, c[9], 'pressed'), (org, NULL, c[12], 'shown');
  INSERT INTO public.scan_leads (organization_id, offer_id, certificate_id, name, phone, consent) SELECT org, offer, x.id, 'Lead', x.phone, 'y' FROM (VALUES (c[1], '919876543210'), (c[1], '919876543211'), (c[9], '919876543212')) AS x(id, phone);

  -- E2. Free and Starter: three totals, equal to the events, the same on every page, and nothing else.
  FOREACH k IN ARRAY ARRAY['free', 'starter'] LOOP
    IF k = 'starter' THEN INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'starter'); END IF;
    PERFORM t.is(public.organization_plan(org), k, 'the plan'); got := public.get_certificate_journey(org);
    PERFORM t.is(got, jsonb_build_object('full', false, 'issued', pg_temp.events(org, 'issued'), 'scans', pg_temp.events(org, 'scanned'), 'shares', pg_temp.events(org, 'shared')), k || ': three totals that equal the events');
    PERFORM t.is(got, '{"full": false, "issued": 14, "scans": 8, "shares": 4}'::jsonb, k || ': the numbers themselves'); PERFORM t.is(public.get_certificate_counts(org), (got - 'full') || '{"link_clicks": null}', k || ': the first page says the same');
    PERFORM t.is(public.get_engagement('batch', batch), '{"issued": 12, "scans": 6, "shares": 4}'::jsonb, k || ': one batch'); PERFORM t.is(public.get_engagement('print_order', job), '{"issued": 2, "scans": 2, "shares": 0}'::jsonb, k || ': one print order');
    FOREACH by_ IN ARRAY ARRAY['get_top_sharers(%L)', 'get_monthly_report(%L, current_date)', 'get_verification_funnel(%L, 30)'] LOOP PERFORM t.fails(format('SELECT public.' || by_, org), 'PT403'); END LOOP;
    UPDATE public.feature_switches SET enabled = true WHERE name = 'comparisons';
    FOREACH by_ IN ARRAY ARRAY['compare_certificates(%L, ''batch'')', 'get_cohorts(%L)', 'get_benchmark(%L)'] LOOP PERFORM t.fails(format('SELECT public.' || by_, org), 'PT403'); END LOOP;
  END LOOP;
  PERFORM t.login(b); PERFORM t.is(public.get_certificate_counts(org), NULL::jsonb, 'not for anyone else'); PERFORM t.fails(format('SELECT public.get_certificate_journey(%L)', org), '42501'); PERFORM t.fails(format('SELECT public.get_cohorts(%L)', org), '42501'); PERFORM t.login(a);

  -- E3. Growth: every step of the path equals the events.
  UPDATE public.account_plans SET plan = 'growth' WHERE account_id = a; whole := public.get_certificate_journey(org);
  PERFORM t.is((SELECT string_agg(whole->>x.k, ',' ORDER BY x.n) FROM unnest(ARRAY['issued', 'delivered', 'opened', 'downloaded', 'shared', 'checked', 'shown', 'pressed', 'leads', 'admitted', 'shares', 'scans']) WITH ORDINALITY AS x(k, n)), '14,3,3,1,3,5,3,2,3,0,4,8', 'the path');
  FOR item IN SELECT * FROM (VALUES ('issued', 'issued', false), ('opened', 'opened', true), ('downloaded', 'downloaded', true), ('shared', 'shared', true), ('checked', 'scanned', true), ('shares', 'shared', false), ('scans', 'scanned', false), ('leads', 'funnel_lead', false)) AS x(step, event, each) LOOP
    PERFORM t.is((whole->>item.step)::integer, pg_temp.events(org, item.event, item.each), item.step || ' equals the events');
  END LOOP;
  PERFORM t.is((whole->>'delivered')::bigint, (SELECT count(DISTINCT e.certificate_id) FROM public.analytics_events AS e WHERE e.organization_id = org AND e.event = 'delivered' AND NOT EXISTS (SELECT 1 FROM public.analytics_events AS x WHERE x.certificate_id = e.certificate_id AND x.event = 'bounced')), 'delivered equals the events');
  PERFORM t.is((SELECT string_agg(x.n::text, ',' ORDER BY x.event) FROM (SELECT event, count(DISTINCT certificate_id) AS n FROM public.analytics_events WHERE organization_id = org AND event IN ('funnel_click', 'funnel_impression') AND category = 'issuer' GROUP BY event) AS x), (whole->>'pressed') || ',' || (whole->>'shown'), 'the offer equals the events');
  PERFORM t.is(whole->'emails', '{"sent": 6, "opened": 1, "delivered": 3, "not_delivered": 2}'::jsonb, 'a spam report does not undo a delivery, a bounce does');
  PERFORM t.is(whole->'scan_kinds', '{"typed": 2, "visitors": 4, "not_known": 1, "qr_or_link": 5, "visitors_not_known": 3}'::jsonb, 'different visitors and repeat checks'); PERFORM t.is(whole->'places'->0->>'city', 'Pune', 'a place'); PERFORM t.is(whole->'places'->1->>'city', NULL, 'a place with one check is not named');
  PERFORM t.is((SELECT sum((m->>'checks')::integer)::integer FROM jsonb_array_elements(whole->'months') AS m), 8, 'the months add up'); PERFORM t.is(whole->'branches', '[]'::jsonb, 'no branches on Growth');
  PERFORM t.is((SELECT sum((x->>'emails_delivered')::integer) || ',' || sum((x->>'scans')::integer) || ',' || sum((x->>'issued')::integer) FROM jsonb_array_elements(public.get_monthly_report(org, month_)->'batches') AS x), '3,8,14', 'the monthly table agrees'); PERFORM t.is(public.get_verification_funnel(org, 7)->>'scans', '8', 'and so does the chart');
  PERFORM t.is(jsonb_array_length(public.get_verification_funnel(org, 7)->'top_certificates'), 4, 'its list holds only certificates with a page');

  -- Branches come with Institute, by every way in.
  FOREACH by_ IN ARRAY ARRAY['compare_certificates(%L, ''branch'')', 'compare_certificates(%L, ''course'', _branch => ''Pune'')', 'get_certificate_journey(%L, _branch => ''Pune'')', 'get_top_sharers(%L, _branch => ''Pune'')'] LOOP PERFORM t.fails(format('SELECT public.' || by_, org), 'PT403'); END LOOP;
  UPDATE public.account_plans SET plan = 'institute' WHERE account_id = a; PERFORM t.is(public.get_certificate_journey(org)->'branches', '["Nashik", "Pune"]'::jsonb, 'branches');
  -- Split any way, each column adds up to the report above it. So does a filter: Pune here is the same as Pune there.
  FOREACH by_ IN ARRAY ARRAY['batch', 'course', 'branch', 'template', 'month'] LOOP got := public.compare_certificates(org, by_);
    FOREACH k IN ARRAY ARRAY['issued', 'delivered', 'opened', 'downloaded', 'shared', 'checked', 'scans', 'pressed', 'leads', 'admitted'] LOOP PERFORM t.is((SELECT sum((x->>k)::integer)::integer FROM jsonb_array_elements(got) AS x), (whole->>k)::integer, by_ || ': ' || k); END LOOP; END LOOP;
  got := public.compare_certificates(org, 'branch'); PERFORM t.is((SELECT string_agg((x->>'name') || ' ' || (x->>'issued') || ' ' || (x->>'scans') || ' ' || (x->>'leads'), ', ') FROM jsonb_array_elements(got) AS x), 'Nashik 6 1 1, Pune 5 4 2, Not given 3 3 0', 'the branches');
  FOR item IN SELECT x->>'name' AS name, x AS line FROM jsonb_array_elements(got) AS x WHERE x->>'name' <> 'Not given' LOOP
    FOREACH k IN ARRAY ARRAY['issued', 'delivered', 'opened', 'downloaded', 'shared', 'checked', 'scans', 'pressed', 'leads', 'admitted'] LOOP PERFORM t.is(public.get_certificate_journey(org, _branch => item.name)->>k, item.line->>k, item.name || ': ' || k); END LOOP; END LOOP;
  PERFORM t.is(public.compare_certificates(org, 'branch', _course => 'Java')->0->>'issued', '3', 'branches within a course'); PERFORM t.is(public.get_certificate_journey(org, job)->>'scans', '2', 'a print order is a batch'); PERFORM t.is((SELECT string_agg(x->>'name', ',' ORDER BY x->>'name') FROM jsonb_array_elements(public.compare_certificates(org, 'batch')) AS x), 'Batch,Fest', 'and has its name');
  -- People who bring the most, among the certificates chosen.
  PERFORM t.is((SELECT string_agg(shares || '/' || checks || '/' || leads, ' ') FROM public.get_top_sharers(org)), '2/3/2 1/1/1 1/1/0', 'top promoters'); PERFORM t.is((SELECT string_agg(shares || '/' || checks || '/' || leads, ' ') FROM public.get_top_sharers(org, _branch => 'Nashik')), '1/1/1', 'in one branch'); PERFORM t.is((SELECT count(*)::integer FROM public.get_top_sharers(org, _course => 'Tally')), 2, 'in one course');
  -- The issuer marks an admission, and it appears everywhere.
  SELECT id INTO lead FROM public.scan_leads WHERE organization_id = org AND phone = '919876543210'; PERFORM public.set_scan_lead_status(lead, 'admitted');
  PERFORM t.is(public.get_certificate_journey(org)->>'admitted', '1', 'admitted'); PERFORM t.is((SELECT x->>'admitted' FROM jsonb_array_elements(public.compare_certificates(org, 'branch')) AS x WHERE x->>'name' = 'Pune'), '1', 'in its branch');
  -- More than fifty: the rest are one row, so the columns still add up.
  INSERT INTO public.certificates (organization_id, template_id, recipient_name, recipient_data, status, issued_at, serial_number, verification_token) SELECT org, template_id, 'Many', jsonb_build_object('course', 'Course ' || g), 'active', now(), 'MANY-' || g, 'many-' || g FROM public.certificates, generate_series(1, 60) AS g WHERE id = c[1];
  got := public.compare_certificates(org, 'course'); PERFORM t.is(jsonb_array_length(got), 51, 'fifty and the rest'); PERFORM t.is(got->50->>'name', 'All others (13)', 'the rest'); PERFORM t.is((SELECT sum((x->>'issued')::integer)::integer FROM jsonb_array_elements(got) AS x), 74, 'still add up');

  -- E4. The month's numbers, the path of its certificates, and one action.
  UPDATE public.account_plans SET plan = 'growth' WHERE account_id = a; facts := public.report_facts(org, month_, (month_ + interval '1 month')::date - 1);
  PERFORM t.is((SELECT string_agg(facts->>x.k, ',' ORDER BY x.n) FROM unnest(ARRAY['issued', 'delivered', 'opened', 'shared', 'checked', 'scans', 'shares', 'leads', 'admitted', 'offers']) WITH ORDINALITY AS x(k, n)), '74,3,3,3,5,8,4,3,1,true', 'the facts');
  FOR item IN SELECT * FROM (VALUES ('issued', 'issued'), ('scans', 'scanned'), ('shares', 'shared'), ('leads', 'funnel_lead')) AS x(k, event) LOOP PERFORM t.is((facts->>item.k)::integer, pg_temp.events(org, item.event), 'in the email: ' || item.k); END LOOP;
  PERFORM t.is(facts->>'action', 'Do this next: contact the 2 people who asked and have not been contacted yet.', 'one action'); PERFORM t.is(facts::text ~ 'Lead|9876|Person', false, 'no personal details');
  PERFORM public.set_scan_lead_status(id, 'contacted') FROM public.scan_leads WHERE organization_id = org AND phone = '919876543211'; PERFORM t.is(public.report_facts(org, month_, today)->>'action', 'Do this next: contact the person who asked and has not been contacted yet.', 'one person');
  -- The owner gets it without asking for it, once, in the first week of the next month, and not on Starter or once turned off.
  PERFORM t.is(public.queue_reports(), 0, 'nothing while the switch is off'); UPDATE public.feature_switches SET enabled = true WHERE name = 'email_automations';
  INSERT INTO public.certificates (organization_id, template_id, recipient_name, status, issued_at, serial_number, verification_token) SELECT org, template_id, 'Earlier', 'active', last_month::timestamp AT TIME ZONE 'Asia/Kolkata' + interval '3 days', 'EARLY-1', 'early-1' FROM public.certificates WHERE id = c[1];
  PERFORM t.is(public.get_email_settings(org)->>'monthly_report', 'true', 'on by default');
  IF extract(day FROM today) <= 7 THEN
    UPDATE public.account_plans SET plan = 'starter' WHERE account_id = a; PERFORM public.queue_reports(); PERFORM t.is((SELECT count(*)::integer FROM public.issuer_emails WHERE organization_id = org AND kind = 'monthly_report'), 0, 'not on Starter'); UPDATE public.account_plans SET plan = 'growth' WHERE account_id = a;
    PERFORM public.save_email_settings(org, '{"monthly_report":false}'); PERFORM public.queue_reports(); PERFORM t.is((SELECT count(*)::integer FROM public.issuer_emails WHERE organization_id = org AND kind = 'monthly_report'), 0, 'off means off'); PERFORM public.save_email_settings(org, '{"monthly_report":true}');
    PERFORM public.queue_reports(); PERFORM public.queue_reports(); PERFORM t.is((SELECT string_agg(email || ' ' || (data->>'issued') || ' ' || (data->>'month'), ';') FROM public.issuer_emails WHERE organization_id = org AND kind = 'monthly_report'), 'a@reports.in 1 ' || to_char(last_month, 'FMMonth YYYY'), 'one email, to the owner, about last month');
  ELSE -- the rest of this test needs one
    PERFORM public.queue_issuer_email(org, 'monthly_report', 'report:' || org || ':month:' || last_month, public.report_facts(org, last_month, month_ - 1) || jsonb_build_object('month', to_char(last_month, 'FMMonth YYYY')));
  END IF;
  -- Opens come back from the email service, and Support sees how many are read.
  INSERT INTO public.support_staff (user_id) VALUES (staff); PERFORM t.login(staff); before := public.support_report_emails(30);
  LOOP mail := public.claim_issuer_emails(); EXIT WHEN mail IS NULL;
    PERFORM public.finish_issuer_emails((mail->>'group_id')::uuid, (SELECT jsonb_agg(jsonb_build_object('id', e->>'id', 'provider_id', 'p')) FROM jsonb_array_elements(mail->'emails') AS e)); END LOOP;
  SELECT id INTO letter FROM public.issuer_emails WHERE organization_id = org AND kind = 'monthly_report'; got := public.support_report_emails(30); PERFORM t.is((got->>'sent')::integer > (before->>'sent')::integer, true, 'sent'); PERFORM t.is(got->>'opened', before->>'opened', 'not read yet');
  -- Either the email service says so, or the owner presses the button. Nobody else's press counts.
  PERFORM t.login(b); PERFORM public.open_report_email(letter); PERFORM t.is((SELECT opened_at FROM public.issuer_emails WHERE id = letter), NULL::timestamptz, 'not by someone else'); PERFORM t.login(a); PERFORM public.open_report_email(letter); PERFORM t.login(staff);
  PERFORM t.is((public.support_report_emails(30)->>'opened')::integer, (before->>'opened')::integer + 1, 'the button'); UPDATE public.issuer_emails SET opened_at = NULL WHERE id = letter;
  PERFORM public.record_email_activity(letter, 'opened'); PERFORM public.record_email_activity(letter, 'opened'); PERFORM t.is((public.support_report_emails(30)->>'opened')::integer, (before->>'opened')::integer + 1, 'read, once'); PERFORM t.login(a); PERFORM t.fails('SELECT public.support_report_emails(30)', '42501');

  -- E5. Months compared over the same 30 days. Small months and unfinished ones have no result.
  INSERT INTO public.certificates (organization_id, template_id, recipient_name, status, issued_at, serial_number, verification_token) SELECT org, template_id, 'Older', 'active', older::timestamp AT TIME ZONE 'Asia/Kolkata' + interval '1 day', 'OLD-' || g, 'old-' || g FROM public.certificates, generate_series(1, 20) AS g WHERE id = c[1];
  SELECT array_agg(id ORDER BY serial_number) INTO o FROM public.certificates WHERE organization_id = org AND recipient_name = 'Older';
  INSERT INTO public.certificate_verifications (certificate_id, event_type, platform, verified_at) SELECT o[x.i], x.e, x.p, older::timestamp AT TIME ZONE 'Asia/Kolkata' + make_interval(days => x.d) FROM (VALUES (1, 'share', 'whatsapp', 5), (1, 'share', 'whatsapp', 6), (1, 'verification', NULL, 6), (2, 'verification', NULL, 30), (3, 'verification', NULL, 32), (4, 'certificate_view', NULL, 2)) AS x(i, e, p, d);
  got := public.get_cohorts(org);
  PERFORM t.is((SELECT x FROM jsonb_array_elements(got) AS x WHERE x->>'month' = older::text), jsonb_build_object('month', older, 'issued', 20, 'state', 'ready', 'opened', 1, 'shared', 1, 'checked', 2, 'leads', 0), 'a month that can be compared. The check on day 32 is too late');
  PERFORM t.is((SELECT x FROM jsonb_array_elements(got) AS x WHERE x->>'month' = last_month::text), jsonb_build_object('month', last_month, 'issued', 1, 'state', 'small'), 'one certificate says nothing, so nothing is given'); PERFORM t.is((SELECT x FROM jsonb_array_elements(got) AS x WHERE x->>'month' = month_::text), jsonb_build_object('month', month_, 'issued', 72, 'state', 'early'), 'this month is not over');
  UPDATE public.feature_switches SET enabled = false WHERE name = 'comparisons'; PERFORM t.fails(format('SELECT public.get_cohorts(%L)', org), 'PT403'); UPDATE public.feature_switches SET enabled = true WHERE name = 'comparisons';

  -- Averages: real organisations only, at least as many as Qertiva decided, and each with 100 certificates.
  PERFORM t.fails('UPDATE public.product_settings SET benchmark_min_organizations = 4', '23514'); UPDATE public.product_settings SET benchmark_min_organizations = NULL;
  UPDATE public.organizations SET is_test = true WHERE id NOT IN (org, other); INSERT INTO public.certificate_verifications (certificate_id) SELECT id FROM public.certificates WHERE organization_id = org AND recipient_name = 'Older' AND id = o[5];
  PERFORM t.issue(org, 20);
  FOR n IN 1..5 LOOP
    DECLARE p uuid := t.person(n || '@peer.in'); peer uuid := t.org(p, 'Peer ' || n); made uuid;
    BEGIN INSERT INTO public.certificate_credit_accounts (account_id, balance) VALUES (p, 500) ON CONFLICT (account_id) DO UPDATE SET balance = 500; PERFORM t.login(p); made := t.issue(peer, 100);
      INSERT INTO public.certificate_verifications (certificate_id, event_type, platform) SELECT id, 'share', 'whatsapp' FROM public.certificates WHERE batch_id = made ORDER BY id LIMIT n * 10; INSERT INTO public.certificate_verifications (certificate_id) SELECT id FROM public.certificates WHERE batch_id = made ORDER BY id LIMIT n * 20; END;
  END LOOP; PERFORM t.login(a);
  PERFORM t.is(public.get_benchmark(org), NULL::jsonb, 'nothing until the number is decided'); UPDATE public.product_settings SET benchmark_min_organizations = 6; PERFORM t.is(public.get_benchmark(org), NULL::jsonb, 'five are not six');
  UPDATE public.product_settings SET benchmark_min_organizations = 5; got := public.get_benchmark(org); PERFORM t.is(got - 'mine', '{"organizations": 5, "shared": 0.300, "checked": 0.600}'::jsonb, 'the middle one of five');
  n := (SELECT count(*) FROM public.certificates WHERE organization_id = org); PERFORM t.is(got->'mine', jsonb_build_object('shared', round(4.0 / n, 3), 'checked', round(8.0 / n, 3)), 'mine, counted the same way');
  PERFORM t.is(got::text LIKE '%Peer%', false, 'nobody is named'); UPDATE public.organizations SET is_test = true WHERE name = 'Peer 5'; PERFORM t.is(public.get_benchmark(org), NULL::jsonb, 'a test organisation does not count');

  -- Alerts. A fall means something only after four steady weeks. The usual number is a day, over 28 days: 187 / 28.
  UPDATE public.feature_switches SET enabled = true WHERE name = 'alerts'; PERFORM t.login(b); small := t.issue(other, 1); INSERT INTO public.account_plans (account_id, plan) VALUES (b, 'growth'); SELECT id INTO item FROM public.certificates WHERE batch_id = small;
  INSERT INTO public.certificate_verifications (certificate_id, verified_at) SELECT item.id, now() - make_interval(days => w * 7 + 2) FROM generate_series(2, 4) AS w, generate_series(1, 60); PERFORM public.run_alerts(); PERFORM t.is((SELECT count(*)::integer FROM public.issuer_emails WHERE organization_id = other), 0, 'three busy weeks are not enough');
  INSERT INTO public.certificate_verifications (certificate_id, verified_at) SELECT item.id, now() - interval '9 days' FROM generate_series(1, 55); INSERT INTO public.certificate_verifications (certificate_id, verified_at) SELECT item.id, now() - interval '2 days' FROM generate_series(1, 11);
  PERFORM public.run_alerts(); PERFORM public.run_alerts(); PERFORM t.is((SELECT string_agg(kind || ' ' || data::text, ';') FROM public.issuer_emails WHERE organization_id = other), 'scan_drop {"week": 11, "usual": 55}', 'one alert'); DELETE FROM public.issuer_emails WHERE organization_id = other;
  INSERT INTO public.certificate_verifications (certificate_id, verified_at) VALUES (item.id, now() - interval '2 days'); PERFORM public.run_alerts(); PERFORM t.is((SELECT count(*)::integer FROM public.issuer_emails WHERE organization_id = other), 0, 'a smaller fall is not an alert');
  PERFORM public.save_email_settings(other, '{"notify_scan_spike":false}'); INSERT INTO public.certificate_verifications (certificate_id) SELECT item.id FROM generate_series(1, 200); PERFORM public.run_alerts(); PERFORM t.is((SELECT count(*)::integer FROM public.issuer_emails WHERE organization_id = other), 0, 'turned off');
  PERFORM public.save_email_settings(other, '{"notify_scan_spike":true}'); PERFORM public.run_alerts(); PERFORM t.is((SELECT string_agg(kind || ' ' || data::text, ';') FROM public.issuer_emails WHERE organization_id = other), 'scan_spike {"today": 200, "usual": 7}', 'a rise');
END $$;
SET LOCAL ROLE authenticated;
SELECT t.fails('SELECT public.certificate_steps(gen_random_uuid(), NULL, NULL, NULL, NULL, NULL)', '42501'), t.fails('SELECT public.report_facts(gen_random_uuid(), current_date, current_date)', '42501');
RESET ROLE; SET LOCAL ROLE anon;
SELECT t.fails('SELECT public.get_certificate_counts(gen_random_uuid())', '42501'), t.fails('SELECT public.get_cohorts(gen_random_uuid())', '42501');
ROLLBACK;
