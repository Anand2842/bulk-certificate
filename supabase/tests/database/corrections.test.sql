BEGIN;
-- 1.11 Name correction: same code and QR, no charge, full history.
DO $$
DECLARE a uuid := t.person('n@names.in'); stranger uuid := t.person('s@stranger.in'); org uuid; batch uuid; cert public.certificates; after public.certificates;
  request uuid := gen_random_uuid(); history jsonb; mail jsonb; n integer;
BEGIN
  org := t.org(a, 'Names Institute'); PERFORM t.login(a); batch := t.issue(org, 2, NULL, gen_random_uuid(), 'p%s@example.com');
  SELECT * INTO cert FROM public.certificates WHERE batch_id = batch ORDER BY created_at LIMIT 1;
  UPDATE public.certificates SET recipient_data = recipient_data || jsonb_build_object('line', recipient_name) WHERE id = cert.id;

  PERFORM public.correct_certificate_name(cert.id, '  Priya Sharma ', 'Spelling', request);
  PERFORM t.is(public.correct_certificate_name(cert.id, 'Priya Sharma', 'Spelling', request), request, 'a retry changes nothing');
  SELECT * INTO after FROM public.certificates WHERE id = cert.id;
  PERFORM t.is(after.recipient_name, 'Priya Sharma', 'corrected');
  PERFORM t.is(after.serial_number, cert.serial_number, 'same code'); PERFORM t.is(after.verification_token, cert.verification_token, 'same QR code');
  PERFORM t.is(after.recipient_token, cert.recipient_token, 'same private link'); PERFORM t.is(after.issued_at, cert.issued_at, 'same issue date');
  PERFORM t.is(after.recipient_data->>'line', 'Priya Sharma', 'copies of the name'); PERFORM t.is(after.recipient_data->>'course', 'Tally', 'other details');
  PERFORM t.is((public.get_certificate_usage(org)->>'free_used')::int, 2, 'nothing charged');
  PERFORM t.is((SELECT p.recipient_name FROM public.get_certificate_verification_page(cert.verification_token) AS p), 'Priya Sharma', 'the printed QR code shows the new name');
  PERFORM t.is(public.get_recipient_certificate(cert.recipient_token)->>'recipient_name', 'Priya Sharma', 'private link');

  history := public.get_certificate_lifecycle(cert.id)->'events'->0;
  PERFORM t.is(history->>'previous_name', 'Person 1', 'old name kept'); PERFORM t.is(history->>'new_name', 'Priya Sharma', 'new name kept');
  PERFORM t.is(history->>'actor_id', a::text, 'who'); PERFORM t.is(history->>'reason', 'Spelling', 'why'); PERFORM t.is(history ? 'occurred_at', true, 'when');

  -- The recipient is told again, and the email knows why.
  PERFORM t.is((public.queue_certificate_emails(NULL, cert.id)->>'queued')::int, 1, 'notify again');
  PERFORM t.is((public.queue_certificate_emails(batch)->>'queued')::int, 1, 'the other recipient');
  UPDATE public.certificate_emails SET status = 'failed' WHERE organization_id <> org AND status IN ('queued', 'sending'); -- a real email waiting on live is not part of this
  mail := public.claim_certificate_emails();
  PERFORM t.is((SELECT string_agg((e->>'recipient_name') || ':' || (e->>'corrected'), ',' ORDER BY e->>'recipient_name') FROM jsonb_array_elements(mail->'emails') AS e),
    'Person 2:false,Priya Sharma:true', 'only the corrected one says so');

  PERFORM t.fails(format('SELECT public.correct_certificate_name(%L, ''Priya Sharma'', ''Again'', gen_random_uuid())', cert.id), 'PT400');
  PERFORM t.fails(format('SELECT public.correct_certificate_name(%L, '' '', ''Again'', gen_random_uuid())', cert.id), 'PT400');
  PERFORM t.fails(format('SELECT public.correct_certificate_name(%L, ''X'', '' '', gen_random_uuid())', cert.id), 'PT400');
  PERFORM t.fails(format('SELECT public.correct_certificate_name(%L, ''X'', ''Other'', %L)', cert.id, request), 'PT409');
  FOR n IN 2..3 LOOP PERFORM public.correct_certificate_name(cert.id, 'Name ' || n, 'Again', gen_random_uuid()); END LOOP;
  PERFORM t.fails(format('SELECT public.correct_certificate_name(%L, ''Fourth'', ''Again'', gen_random_uuid())', cert.id), 'PT409');

  PERFORM t.login(stranger);
  PERFORM t.fails(format('SELECT public.correct_certificate_name(%L, ''Mine'', ''Theft'', gen_random_uuid())', cert.id), '42501');
  PERFORM t.login(a);
  SELECT * INTO cert FROM public.certificates WHERE batch_id = batch AND recipient_name = 'Person 2';
  PERFORM public.manage_certificate_lifecycle(cert.id, 'revoke', 'Wrong person', gen_random_uuid());
  PERFORM t.fails(format('SELECT public.correct_certificate_name(%L, ''X'', ''Late'', gen_random_uuid())', cert.id), 'PT409');

  -- 1.17 No way round the history through the API.
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM t.fails(format('UPDATE public.certificates SET recipient_name = ''Free copy'' WHERE id = %L', after.id), '42501');
  PERFORM t.fails(format('UPDATE public.certificates SET recipient_data = ''{}'' WHERE id = %L', after.id), '42501');
  PERFORM t.fails(format('INSERT INTO public.certificates (organization_id, template_id, serial_number, recipient_name) VALUES (%L, %L, ''X'', ''Y'')', org, after.template_id), '42501');
  EXECUTE 'RESET ROLE';
END $$;

-- 1.10 Optional end dates.
DO $$
DECLARE a uuid := t.person('e@ends.in'); org uuid := t.org(a, 'Ends Institute'); batch uuid; cert public.certificates; design uuid := t.template(org); newer public.certificates;
  rows jsonb := jsonb_build_array(jsonb_build_object('template_id', design, 'recipient_name', 'Asha', 'recipient_data', '{}'::jsonb));
  designs jsonb := jsonb_build_array(jsonb_build_object('template_id', design, 'verification_fields', '[]'::jsonb,
    'config', '{"fields":[],"width":842,"height":595,"organizationName":"Ends Institute"}'::jsonb));
  ends timestamptz := now() + interval '2 years';
BEGIN
  PERFORM t.login(a);
  batch := public.issue_certificates(org, 'Safety', rows, designs, gen_random_uuid(), ends);
  SELECT * INTO cert FROM public.certificates WHERE batch_id = batch;
  PERFORM t.is(cert.valid_until, ends, 'chosen end date');
  PERFORM t.is((SELECT p.status FROM public.get_certificate_verification_page(cert.serial_number) AS p), 'active', 'valid until then');
  batch := public.issue_certificates(org, 'Life', rows, designs, gen_random_uuid());
  PERFORM t.is((SELECT valid_until FROM public.certificates WHERE batch_id = batch), NULL::timestamptz, 'no date means for life');
  PERFORM t.fails(format('SELECT public.issue_certificates(%L, ''Past'', %L, %L, gen_random_uuid(), now() - interval ''1 day'')', org, rows, designs), 'PT400');
  PERFORM public.manage_certificate_lifecycle(cert.id, 'reissue', 'Lost', gen_random_uuid());
  SELECT * INTO newer FROM public.certificates WHERE organization_id = org AND status = 'active' AND valid_until IS NOT NULL;
  PERFORM t.is(newer.valid_until, ends, 'the replacement keeps the date');
  PERFORM t.is((SELECT p.status FROM public.get_certificate_verification_page(cert.serial_number) AS p), 'reissued', 'the old code says replaced');
  UPDATE public.certificates SET valid_until = now() - interval '1 second' WHERE id = newer.id;
  PERFORM t.is((SELECT p.status || ':' || p.recipient_name FROM public.get_certificate_verification_page(newer.serial_number) AS p), 'ended:Asha', 'after the date the record stays');
END $$;

-- 1.10 Typed codes are limited. QR codes are not.
DO $$
DECLARE a uuid := t.person('l@limit.in'); org uuid := t.org(a, 'Limit Institute'); cert public.certificates; batch uuid; n integer;
BEGIN
  PERFORM t.login(a); batch := t.issue(org, 1);
  SELECT * INTO cert FROM public.certificates WHERE batch_id = batch;
  PERFORM set_config('request.headers', '{"cf-connecting-ip":"198.51.100.7"}', true);
  -- A crowd scanning QR codes that find nothing uses up none of the limit.
  FOR n IN 1..70 LOOP PERFORM public.get_certificate_verification_page(md5('unknown' || n)); PERFORM public.verify_print_certificate('print-' || md5('unknown' || n)::uuid); END LOOP;
  PERFORM t.is((SELECT count(*)::int FROM public.code_lookup_misses WHERE network_hash = public.request_network()), 0, 'QR scans are not counted');
  FOR n IN 1..59 LOOP PERFORM public.get_certificate_verification_page('QRT-2026-GUESS' || n); END LOOP;
  PERFORM t.is((SELECT count(*)::int FROM public.get_certificate_verification_page(cert.serial_number)), 1, 'still allowed at 59');
  PERFORM public.verify_print_certificate('PRINT-GUESS');
  PERFORM t.is(coalesce(current_setting('response.status', true), ''), '', 'the 60th wrong code still gets an ordinary answer');
  PERFORM t.is((SELECT count(*)::int FROM public.get_certificate_verification_page(cert.serial_number)), 0, 'a right code waits too');
  PERFORM t.is(current_setting('response.status', true), '429', 'and the reply says so');
  PERFORM public.verify_print_certificate('PRINT-2');
  PERFORM t.is((SELECT sum(misses) || ' wrong, ' || sum(held) || ' turned away' FROM public.code_lookup_misses WHERE network_hash = public.request_network()), '60 wrong, 2 turned away', 'every attempt is logged');
  PERFORM set_config('response.status', '', true);
  FOR n IN 1..100 LOOP PERFORM t.is((SELECT count(*)::int FROM public.get_certificate_verification_page(cert.verification_token)), 1, 'a QR scan still works'); END LOOP;
  PERFORM t.is((SELECT count(*)::int FROM public.get_certificate_verification_page(md5('unknown'))), 0, 'and an unknown QR code is still answered');
  PERFORM t.is(current_setting('response.status', true), '', 'no scan is held back');
  PERFORM set_config('request.headers', '{"cf-connecting-ip":"198.51.100.8"}', true);
  PERFORM t.is((SELECT count(*)::int FROM public.get_certificate_verification_page(cert.serial_number)), 1, 'another network is not affected');
  PERFORM set_config('request.headers', '{"cf-connecting-ip":"198.51.100.7"}', true);
  UPDATE public.code_lookup_misses SET slot = slot - interval '11 minutes' WHERE network_hash = public.request_network();
  PERFORM t.is((SELECT count(*)::int FROM public.get_certificate_verification_page(cert.serial_number)), 1, 'the wait ends');
  PERFORM set_config('request.headers', '', true);
  EXECUTE 'SET LOCAL ROLE anon';
  PERFORM t.is((SELECT count(*)::int FROM public.get_certificate_verification_page(cert.serial_number)), 1, 'anyone can verify');
  PERFORM t.fails(format('SELECT * FROM public.verify_certificate_by_token(%L)', cert.serial_number), '42501');
  PERFORM t.fails('SELECT public.find_print_certificate(''PRINT-1'')', '42501');
  EXECUTE 'RESET ROLE';
END $$;

-- A GET request runs read-only, so its misses could not be counted. It gets the same refusal for a right code and a wrong one.
SAVEPOINT get_request;
SET TRANSACTION READ ONLY;
DO $$
DECLARE cert public.certificates;
BEGIN
  SELECT c.* INTO cert FROM public.certificates AS c JOIN public.organizations AS o ON o.id = c.organization_id WHERE o.name = 'Limit Institute';
  PERFORM t.fails(format('SELECT * FROM public.get_certificate_verification_page(%L)', cert.serial_number), 'PT405');
  PERFORM t.fails('SELECT public.verify_print_certificate(''PRINT-1'')', 'PT405');
  PERFORM t.fails(format('SELECT public.log_certificate_verification(%L, ''x'')', cert.serial_number), 'PT405');
  PERFORM t.fails('SELECT public.log_certificate_verification(''QRT-NOPE'', ''x'')', 'PT405');
  PERFORM t.is((SELECT count(*)::int FROM public.get_certificate_verification_page(cert.verification_token)), 1, 'a QR code is answered either way');
END $$;
ROLLBACK TO SAVEPOINT get_request;

-- 1.12 The recipient's route for wrong details.
DO $$
DECLARE a uuid := t.person('r@reports.in'); stranger uuid := t.person('q@other.in'); org uuid := t.org(a, 'Reports Institute'); cert public.certificates; batch uuid; report record;
BEGIN
  PERFORM t.login(a); batch := t.issue(org, 1);
  SELECT * INTO cert FROM public.certificates WHERE batch_id = batch;
  PERFORM t.login(NULL);
  EXECUTE 'SET LOCAL ROLE anon';
  PERFORM public.report_wrong_details(cert.recipient_token, 'My surname is Sharma');
  PERFORM t.fails(format('SELECT public.report_wrong_details(%L, '' '')', cert.recipient_token), 'PT400');
  PERFORM t.fails('SELECT public.report_wrong_details(gen_random_uuid(), ''Hello'')', 'PT404');
  PERFORM public.report_wrong_details(cert.recipient_token, 'Two'); PERFORM public.report_wrong_details(cert.recipient_token, 'Three');
  PERFORM t.fails(format('SELECT public.report_wrong_details(%L, ''Four'')', cert.recipient_token), 'PT429');
  EXECUTE 'RESET ROLE';
  PERFORM t.login(stranger);
  PERFORM t.is((SELECT count(*)::int FROM public.list_certificate_reports(org)), 0, 'another organisation sees nothing');
  PERFORM t.fails(format('SELECT public.resolve_certificate_report(%L)', (SELECT id FROM public.certificate_reports LIMIT 1)), '42501');
  PERFORM t.login(a);
  SELECT * INTO report FROM public.list_certificate_reports(org) AS r WHERE r.message LIKE 'My surname%';
  PERFORM t.is(report.serial_number, cert.serial_number, 'the issuer sees which certificate');
  PERFORM public.resolve_certificate_report(report.id);
  PERFORM t.is((SELECT count(*)::int FROM public.list_certificate_reports(org)), 2, 'resolved');
END $$;
ROLLBACK;
