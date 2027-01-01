BEGIN;
-- E1 Every action leaves one event, nobody else can read it, nothing can change it, and test organisations stay out.
DO $$
DECLARE a uuid := t.person('o@events.in'); b uuid := t.person('o@rival.in'); staff uuid := t.person('s@events.in'); tester uuid := t.person('t@events.in');
  org uuid; rival uuid; practice uuid; batch uuid; theirs uuid; played uuid; cert public.certificates; rest uuid[]; foreign_cert public.certificates; offer uuid; mail jsonb; letter uuid[]; wa uuid;
  job uuid := gen_random_uuid(); proof uuid; before jsonb; after_ jsonb; item record; fn text; n integer; lead uuid;
BEGIN
  INSERT INTO public.support_staff (user_id) VALUES (staff); PERFORM t.login(staff); before := public.support_scoreboard(30);
  org := t.org(a, 'Event Institute'); rival := t.org(b, 'Rival Institute'); practice := t.org(tester, 'Practice Institute'); PERFORM public.support_set_test_organization(practice, true, 'For practice');
  INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'growth'), (b, 'growth'), (tester, 'growth');
  UPDATE public.organizations SET verification_cta_label = 'Courses', verification_cta_url = 'https://events.example' WHERE id = org;
  UPDATE public.feature_switches SET enabled = true WHERE name = 'scan_offers';
  PERFORM t.login(b); theirs := t.issue(rival, 2, NULL, gen_random_uuid(), 'r%s@events.example'); SELECT * INTO foreign_cert FROM public.certificates WHERE batch_id = theirs LIMIT 1;
  PERFORM t.login(a); batch := t.issue(org, 6, NULL, gen_random_uuid(), 'p%s@events.example');
  SELECT * INTO cert FROM public.certificates WHERE batch_id = batch AND recipient_name = 'Person 1';
  SELECT array_agg(id ORDER BY recipient_name) INTO rest FROM public.certificates WHERE batch_id = batch;
  INSERT INTO public.scan_offers (organization_id, kind, headline, action, status) VALUES (org, 'course', 'Advanced Tally', 'form', 'live') RETURNING id INTO offer;

  -- One person's certificate, through the same functions the website and the message services call. Each service repeats itself.
  PERFORM public.queue_certificate_emails(batch); mail := public.claim_certificate_emails();
  PERFORM public.finish_certificate_emails((mail->>'group_id')::uuid, (SELECT jsonb_agg(jsonb_build_object('id', e->>'id', 'provider_id', 'p')) FROM jsonb_array_elements(mail->'emails') AS e));
  SELECT array_agg(e.id ORDER BY e.email) INTO letter FROM public.certificate_emails AS e WHERE e.batch_id = batch;
  PERFORM t.is((SELECT count(*)::int FROM public.analytics_events WHERE organization_id = org AND event <> 'issued'), 0, 'sent is not delivered');
  EXECUTE 'SET LOCAL ROLE service_role';
  FOR n IN 1..2 LOOP PERFORM public.record_email_event(letter[1], 'p', 'delivered', NULL, false); PERFORM public.record_email_activity(letter[1], 'opened'); END LOOP;
  EXECUTE 'RESET ROLE'; PERFORM t.login(NULL); EXECUTE 'SET LOCAL ROLE anon';
  PERFORM public.log_recipient_event(cert.recipient_token, 'certificate_view'); PERFORM public.log_recipient_event(cert.recipient_token, 'certificate_download');
  PERFORM public.log_recipient_share(cert.recipient_token, 'whatsapp'); PERFORM public.log_recipient_share(cert.recipient_token, 'linkedin_post'); PERFORM public.log_recipient_share(cert.recipient_token, 'linkedin_profile');
  PERFORM public.log_certificate_verification(cert.verification_token, 'Mozilla/5.0 (Linux; Android 14; SecretPhone 9) Mobile', false, 'Pune', 'Maharashtra'); PERFORM public.log_certificate_verification(cert.serial_number, 'x', true);
  PERFORM public.log_certificate_verification('QRT-2026-0000000000000000', 'x', true); -- finds nothing, so it belongs to nobody
  PERFORM public.log_certificate_verification_cta(cert.verification_token);
  PERFORM public.log_scan_offer(cert.id, 'shown', offer); PERFORM public.log_scan_offer(cert.id, 'pressed', offer); PERFORM public.log_scan_offer(cert.id, 'shown');
  PERFORM public.submit_scan_lead(cert.id, offer, 'Asha Secret', '9876543210', 'I agree, Event Institute'); PERFORM public.submit_scan_lead(cert.id, offer, 'Asha Secret', '9876543210', 'I agree, Event Institute');
  -- An offer of one institute cannot be counted on the certificate of another, and a certificate's own ID does not stand in for its private link.
  PERFORM public.log_scan_offer(foreign_cert.id, 'shown', offer); PERFORM public.log_recipient_event(foreign_cert.id, 'certificate_view');
  EXECUTE 'RESET ROLE'; PERFORM t.login(a);
  PERFORM t.is((SELECT string_agg(e.event || coalesce(':' || e.category, ''), ' ' ORDER BY e.event, e.category) FROM public.analytics_events AS e WHERE e.certificate_id = cert.id),
    'delivered:email downloaded funnel_click:issuer funnel_impression:issuer funnel_impression:qertiva funnel_lead:issuer issued:digital issuer_link_clicked message_opened:email opened scanned:qr_or_link scanned:typed shared:linkedin_post shared:linkedin_profile shared:whatsapp',
    'one event for each action');
  PERFORM t.is((SELECT count(*)::int FROM public.analytics_events WHERE organization_id = rival), 2, 'the rival only issued');

  -- A later report adds an event. It does not take the delivery away, which the status on the message does.
  PERFORM public.record_email_event(letter[1], 'p', 'complained', NULL, true); PERFORM public.record_email_event(letter[2], 'p', 'delivered', NULL, false); PERFORM public.record_email_event(letter[2], 'p', 'bounced', 'Full', false);
  PERFORM public.record_email_event(letter[3], 'p', 'bounced', 'Unknown', true); PERFORM public.record_email_activity(letter[4], 'clicked');
  PERFORM t.is((SELECT string_agg(array_position(rest, e.certificate_id) || ':' || e.event, ' ' ORDER BY array_position(rest, e.certificate_id), e.event) FROM public.analytics_events AS e WHERE e.organization_id = org AND e.category = 'email'),
    '1:delivered 1:message_opened 2:bounced 2:delivered 3:bounced 4:delivered 4:message_opened', 'email events');
  INSERT INTO public.certificate_emails (certificate_id, organization_id, batch_id, email, status, kind) VALUES (rest[5], org, batch, 'p5@events.example', 'delivered', 'share');
  PERFORM t.is((SELECT count(*)::int FROM public.analytics_events WHERE certificate_id = rest[5]), 1, 'a nudge is not a delivery');
  ALTER TABLE public.certificate_whatsapp DISABLE TRIGGER USER; ALTER TABLE public.certificate_whatsapp ENABLE TRIGGER record_whatsapp_event; -- what a message costs is tested elsewhere
  INSERT INTO public.certificate_whatsapp (certificate_id, organization_id, batch_id, phone, status, consent_by) VALUES (rest[6], org, batch, '919876500000', 'sent', a) RETURNING id INTO wa;
  PERFORM public.record_whatsapp_events(jsonb_build_array(jsonb_build_object('id', wa, 'status', s)), '{}') FROM unnest(ARRAY['delivered', 'read', 'read']) AS s;
  ALTER TABLE public.certificate_whatsapp ENABLE TRIGGER USER;
  PERFORM t.is((SELECT string_agg(event, ' ' ORDER BY event) FROM public.analytics_events WHERE certificate_id = rest[6] AND category = 'whatsapp'), 'delivered message_opened', 'WhatsApp');

  -- Print Desk.
  INSERT INTO public.print_orders (id, organization_id, created_by, event_name, organizer, vendor_name, title, event_date, due_date, paper, stock, quote, artwork_path, safe_mm, name_y, name_size, name_color, roster)
  VALUES (job, org, a, 'Fest', 'Events', 'Press', 'Winner', current_date, current_date, 'a4', '-', '-', 'x', 10, 40, 30, '#000000', '[]');
  INSERT INTO public.print_proofs (order_id, version, snapshot, print_rows, sample_path, sample_signature, expires_at) VALUES (job, 1, '[]', '[]', 'x', 'x', now()) RETURNING id INTO proof;
  INSERT INTO public.print_issuances (organization_id, order_id, proof_id, page_index, attendee_id, recipient_name, serial_number, verification_token) VALUES (org, job, proof, 0, '1', 'Printed Person', 'PRINT-EVENT-1', 'print-event-1');
  PERFORM public.log_certificate_verification('print-event-1', 'phone', false);
  PERFORM t.is((SELECT string_agg(event || ':' || category, ' ' ORDER BY event) FROM public.analytics_events WHERE print_issuance_id IS NOT NULL AND organization_id = org), 'issued:print scanned:qr_or_link', 'printed certificates');

  -- IDs and categories only. The browser's name went no further than the kind of device.
  PERFORM t.is((SELECT string_agg(e::text, '') ~* 'asha|secret|987654|@|person|QRT-|pune' FROM public.analytics_events AS e WHERE organization_id = org), false, 'no personal details');
  PERFORM t.is((SELECT string_agg(column_name, ',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'analytics_events'), 'event,category,organization_id,certificate_id,print_issuance_id,occurred_at', 'its columns');
  PERFORM t.is((SELECT count(*)::int FROM information_schema.columns WHERE table_schema = 'public' AND column_name IN ('user_agent', 'ip_address')), 0, 'nothing keeps a browser name or an address');
  PERFORM t.is((SELECT device FROM public.certificate_verifications WHERE certificate_id = cert.id AND NOT typed), 'phone', 'the device');

  -- Every event is filed under the organisation that issued the certificate.
  PERFORM t.is((SELECT count(*)::int FROM public.analytics_events AS e LEFT JOIN public.certificates AS c ON c.id = e.certificate_id LEFT JOIN public.print_issuances AS i ON i.id = e.print_issuance_id
    WHERE e.organization_id IS DISTINCT FROM coalesce(c.organization_id, i.organization_id)), 0, 'the right organisation');

  -- A test organisation does all of this too. Its own pages show it, and no shared total does.
  PERFORM t.login(tester); played := t.issue(practice, 4);
  FOR item IN SELECT * FROM public.certificates WHERE batch_id = played LOOP PERFORM public.log_recipient_event(item.recipient_token, 'certificate_view'); PERFORM public.log_certificate_verification(item.verification_token, 'x'); END LOOP;
  PERFORM t.is((SELECT count(*)::int FROM public.analytics_events WHERE organization_id = practice), 0, 'test organisations are left out'); PERFORM t.is(public.get_certificate_journey(practice)->>'scans', '4', 'but can see themselves');
  PERFORM t.login(staff); after_ := public.support_scoreboard(30);
  PERFORM t.is((SELECT string_agg(k || (after_->>k)::int - (before->>k)::int, ' ') FROM unnest(ARRAY['certificates', 'print_certificates', 'batches', 'scans', 'views', 'downloads', 'shares', 'unknown_codes']) AS k),
    'certificates8 print_certificates1 batches2 scans3 views1 downloads1 shares3 unknown_codes1', 'the Support page counts the two real ones');
  PERFORM t.is((after_->'funnel'->>'issued')::int - (before->'funnel'->>'issued')::int, 2, 'and two people who issued'); PERFORM t.is((after_->'funnel'->>'signed_up')::int - (before->'funnel'->>'signed_up')::int, -1, 'the tester was counted as a sign-up, and no longer is');

  -- Nobody can run a counter up by pressing for a minute.
  FOR n IN 1..70 LOOP PERFORM public.log_certificate_verification_cta(cert.verification_token); END LOOP;
  PERFORM t.is((SELECT count(*)::int FROM public.certificate_verifications WHERE certificate_id = cert.id), 60, 'sixty a minute for a certificate');

  -- Nobody can change or remove an event, whoever asks. This runs as the owner of the tables.
  SELECT id INTO lead FROM public.scan_leads WHERE certificate_id = cert.id; PERFORM t.login(a); PERFORM public.set_scan_lead_status(lead, 'admitted');
  FOREACH fn IN ARRAY ARRAY['UPDATE public.certificate_verifications SET verified_at = now() - interval ''1 day'' WHERE certificate_id = %L', 'UPDATE public.certificate_verifications SET event_type = ''share'' WHERE certificate_id = %L',
    'UPDATE public.certificate_verifications SET city = ''Delhi'' WHERE certificate_id = %L', 'DELETE FROM public.certificate_verifications WHERE certificate_id = %L',
    'UPDATE public.certificate_message_events SET event = ''bounced'' WHERE certificate_id = %L', 'DELETE FROM public.certificate_message_events WHERE certificate_id = %L',
    'UPDATE public.scan_offer_events SET event = ''pressed'' WHERE certificate_id = %L', 'DELETE FROM public.scan_offer_events WHERE certificate_id = %L',
    'DELETE FROM public.scan_leads WHERE certificate_id = %L', 'UPDATE public.certificates SET issued_at = now() - interval ''40 days'' WHERE id = %L'] LOOP PERFORM t.fails(format(fn, cert.id), 'PT409'); END LOOP;
  PERFORM t.fails(format('UPDATE public.scan_lead_changes SET status = ''new'' WHERE lead_id = %L', lead), 'PT409'); PERFORM t.fails(format('DELETE FROM public.scan_lead_changes WHERE lead_id = %L', lead), 'PT409'); PERFORM t.fails(format('DELETE FROM public.scan_offers WHERE id = %L', offer), 'PT409');
  FOREACH fn IN ARRAY ARRAY['certificate_verifications', 'certificate_message_events', 'scan_offer_events', 'scan_lead_changes', 'scan_leads CASCADE'] LOOP PERFORM t.fails('TRUNCATE public.' || fn, 'PT409'); END LOOP;

  -- Nor read another organisation's, through a report or from a table.
  PERFORM t.login(b); EXECUTE 'SET LOCAL ROLE authenticated';
  FOREACH fn IN ARRAY ARRAY['get_certificate_journey(%L)', 'get_top_sharers(%L)', 'get_monthly_report(%L, current_date)', 'get_verification_funnel(%L, 30)'] LOOP PERFORM t.fails(format('SELECT public.' || fn, org), '42501'); END LOOP;
  PERFORM t.fails(format('SELECT public.get_offer_results(%L)', offer), '42501');
  PERFORM t.is(public.list_scan_offers(org), NULL::jsonb, 'offers'); PERFORM t.is((SELECT count(*)::int FROM public.list_scan_leads(org)), 0, 'enquiries');
  PERFORM t.is((SELECT count(*)::int FROM public.certificate_verifications), 0, 'no rows of anyone else');
  PERFORM t.login(a); PERFORM t.is((SELECT count(*)::int FROM public.certificate_verifications WHERE event_type = 'verification'), 2, 'its own rows');
  FOREACH fn IN ARRAY ARRAY['city', 'region', 'visitor', 'device', 'typed', '*'] LOOP PERFORM t.fails(format('SELECT %s FROM public.certificate_verifications', fn), '42501'); END LOOP;
  EXECUTE 'RESET ROLE';
  FOR item IN SELECT r.role, x.tab FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) AS r(role), unnest(ARRAY['analytics_events', 'certificate_message_events', 'scan_offer_events', 'scan_lead_changes', 'scan_leads', 'certificate_verifications']) AS x(tab) LOOP
    PERFORM t.is(has_table_privilege(item.role, 'public.' || item.tab, 'INSERT, UPDATE, DELETE, TRUNCATE'), false, item.role || ' cannot write to ' || item.tab);
    PERFORM t.is(has_table_privilege(item.role, 'public.' || item.tab, 'SELECT'), false, item.role || ' cannot read ' || item.tab);
  END LOOP;

  -- Closing an account removes the messages and their addresses. The counts stay.
  PERFORM t.login(staff); SELECT count(*) INTO n FROM public.analytics_events WHERE organization_id = org; PERFORM public.support_close_account(org, 'Asked to close', gen_random_uuid());
  PERFORM t.is((SELECT count(*)::int FROM public.certificate_emails WHERE organization_id = org), 0, 'messages gone'); PERFORM t.is((SELECT count(*)::int FROM public.analytics_events WHERE organization_id = org), n, 'events kept');
  -- Support can still clear a test organisation, events and all.
  PERFORM public.support_clear_test_data(practice, 'Done', gen_random_uuid()); PERFORM t.is((SELECT count(*)::int FROM public.certificate_verifications AS v WHERE v.certificate_id IN (SELECT id FROM public.certificates WHERE organization_id = practice)), 0, 'practice cleared');
END $$;
ROLLBACK;
