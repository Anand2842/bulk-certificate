BEGIN;
DO $$
DECLARE a uuid := t.person('v@validity.in'); org uuid; batch uuid; cert public.certificates; code text; page record; private jsonb; n integer;
BEGIN
  org := t.org(a, 'Validity Institute'); PERFORM t.login(a); batch := t.issue(org, 3);
  SELECT * INTO cert FROM public.certificates WHERE batch_id = batch ORDER BY created_at LIMIT 1;
  code := cert.serial_number;

  -- Valid, with issuer, recipient and both dates. Only chosen fields are public.
  SELECT * INTO page FROM public.get_certificate_verification_page(code);
  PERFORM t.is(page.status, 'active', 'valid'); PERFORM t.is(page.org_name, 'Validity Institute', 'issuer');
  PERFORM t.is(page.recipient_name, 'Person 1', 'recipient'); PERFORM t.is(page.valid_until, now() + interval '1 year', 'end date');
  PERFORM t.is(page.recipient_data, '{"course":"Tally"}'::jsonb, 'hidden field stays hidden');
  PERFORM t.is((SELECT count(*)::int FROM public.get_certificate_verification_page('QRT-2026-NOPE')), 0, 'unknown code');

  -- The private link carries the whole certificate; the public code does not open it.
  private := public.get_recipient_certificate(cert.recipient_token);
  PERFORM t.is(private->'recipient_data'->>'phone', '99', 'private link has every field');
  PERFORM t.is(private->'config' <> 'null'::jsonb, true, 'private link can draw the certificate');
  PERFORM t.is(public.get_recipient_certificate(gen_random_uuid()), NULL::jsonb, 'wrong private link');

  -- A year later.
  PERFORM t.is(public.extend_validity('batch', batch), 0, 'nothing to extend yet');
  UPDATE public.certificates SET valid_until = now() - interval '1 day' WHERE batch_id = batch;
  SELECT * INTO page FROM public.get_certificate_verification_page(code);
  PERFORM t.is(page.status, 'ended', 'ended'); PERFORM t.is(page.recipient_name, 'Person 1', 'the record is still shown');
  PERFORM t.is(public.get_recipient_certificate(cert.recipient_token)->>'status', 'ended', 'ended on the private link');
  PERFORM t.is((SELECT quantity::int FROM public.list_ending_validity(org)), 3, 'listed for renewal');
  PERFORM t.is(public.certificate_credit_balance(org), 247, 'before extending');
  PERFORM t.is(public.extend_validity('certificate', cert.id), 1, 'one extended');
  PERFORM t.is(public.extend_validity('batch', batch), 2, 'the other two');
  PERFORM t.is(public.extend_validity('batch', batch), 0, 'a second click costs nothing');
  PERFORM t.is(public.certificate_credit_balance(org), 244, 'one certificate each');
  PERFORM t.is((SELECT status FROM public.get_certificate_verification_page(code)), 'active', 'valid again');
  -- Extending early keeps the days that are left.
  UPDATE public.certificates SET valid_until = now() + interval '30 days' WHERE id = cert.id;
  PERFORM public.extend_validity('certificate', cert.id);
  PERFORM t.is((SELECT valid_until FROM public.certificates WHERE id = cert.id), now() + interval '30 days' + interval '1 year', 'no days lost');

  -- Every scan result is recorded.
  PERFORM public.log_certificate_verification(code, 'phone');
  PERFORM public.log_certificate_verification('QRT-2026-NOPE', 'phone');
  PERFORM public.manage_certificate_lifecycle(cert.id, 'revoke', 'Wrong person', gen_random_uuid());
  PERFORM public.log_certificate_verification(code, 'phone');
  PERFORM t.is((SELECT string_agg(outcome, ',' ORDER BY outcome) FROM public.certificate_verifications), 'not_found,revoked,valid', 'outcomes');
  PERFORM t.is(public.get_recipient_certificate(cert.recipient_token)->'config', 'null'::jsonb, 'a revoked certificate cannot be downloaded');
  FOR n IN 1..80 LOOP PERFORM public.log_certificate_verification(code, 'flood'); END LOOP;
  PERFORM t.is((public.get_engagement('batch', batch)->>'scans')::int, 60, 'flood is capped');

  SELECT * INTO cert FROM public.certificates WHERE batch_id = batch AND status = 'active' LIMIT 1;
  PERFORM public.log_recipient_event(cert.recipient_token, 'certificate_view');
  PERFORM public.log_recipient_event(cert.recipient_token, 'certificate_download');
  PERFORM public.log_recipient_event(cert.recipient_token, 'linkedin');
  PERFORM public.log_recipient_event(cert.recipient_token, 'verification');
  PERFORM t.is(public.get_engagement('batch', batch) - 'scans' - 'certificates_scanned', '{"issued":3,"views":1,"downloads":1,"shares":1}'::jsonb, 'engagement');

  -- Members cannot give themselves more time.
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM t.fails(format('UPDATE public.certificates SET valid_until = now() + interval ''9 years'' WHERE id = %L', cert.id), '42501');
  EXECUTE 'RESET ROLE';
  PERFORM t.login(t.person('other@elsewhere.in'));
  PERFORM t.fails(format('SELECT public.extend_validity(''batch'', %L)', batch), '42501');
  PERFORM t.is(public.get_engagement('batch', batch), NULL::jsonb, 'other organisations see nothing');
END $$;

-- Print Desk uses the same allowance and the same rules.
DO $$
DECLARE a uuid := t.person('p@printer.in'); org uuid; job uuid := gen_random_uuid(); proof uuid; token text; row_ jsonb;
BEGIN
  org := t.org(a, 'Print House'); PERFORM t.login(a);
  row_ := '[{"attendee_id":"1","recipient_name":"Meena","serial_number":"PRINT-A","verification_token":"print-a"},{"attendee_id":"2","recipient_name":"Ravi","serial_number":"PRINT-B","verification_token":"print-b"}]';
  INSERT INTO public.print_orders (id, organization_id, created_by, event_name, organizer, vendor_name, title, event_date, due_date, paper, stock, quote, artwork_path, safe_mm, name_y, name_size, name_color, status, roster)
  VALUES (job, org, a, 'Annual Day', 'City School', 'Print House', 'Winner', current_date, current_date, 'a4', '', '', 'x', 10, 50, 30, '#000000', 'approved', row_);
  INSERT INTO public.print_proofs (order_id, version, snapshot, print_rows, sample_path, sample_signature, expires_at, status)
  VALUES (job, 1, row_, row_, 'x', 'x', now() + interval '1 day', 'approved') RETURNING id INTO proof;
  INSERT INTO storage.objects (bucket_id, name) VALUES ('print-desk', org || '/' || job || '/press/a.pdf');
  PERFORM public.release_print_order(job, 0, proof, org || '/' || job || '/press/a.pdf');
  PERFORM t.is(public.certificate_credit_balance(org), 248, 'print uses the free allowance');
  PERFORM t.is(public.verify_print_certificate('PRINT-A')->>'status', 'active', 'print valid');
  UPDATE public.print_issuances SET valid_until = now() - interval '1 day' WHERE order_id = job;
  PERFORM t.is(public.verify_print_certificate('PRINT-A')->>'status', 'ended', 'print ended');
  PERFORM public.log_certificate_verification('print-a', 'phone');
  PERFORM t.is((public.get_engagement('print_order', job)->>'scans')::int, 1, 'print scans');
  PERFORM t.is(public.extend_validity('print_order', job), 2, 'print extended');
  PERFORM t.is(public.certificate_credit_balance(org), 246, 'print extension charged');
END $$;
ROLLBACK;
