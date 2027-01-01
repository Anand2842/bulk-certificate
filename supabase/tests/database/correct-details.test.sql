BEGIN;
-- C2. Other details are corrected like the name: same code, no charge, full history, and never another person.
DO $$
DECLARE a uuid := t.person('d@details.in'); colleague uuid := t.person('c@details.in'); helper uuid := t.person('h@qertiva.in'); stranger uuid := t.person('s@elsewhere.in');
  org uuid := t.org(a, 'Details Institute'); batch uuid; cert public.certificates; after public.certificates; other public.certificates; request uuid := gen_random_uuid(); event jsonb; report uuid;
BEGIN
  PERFORM t.login(a); batch := t.issue(org, 3, NULL, gen_random_uuid(), 'p%s@example.com');
  SELECT * INTO cert FROM public.certificates WHERE batch_id = batch AND recipient_name = 'Person 1';
  UPDATE public.certificates SET recipient_name = 'Ahsa Rao', recipient_data = '{"course":"Taly","phone":"99","line":"Ahsa Rao has passed","copy":"Ahsa Rao"}' WHERE id = cert.id RETURNING * INTO cert;

  PERFORM public.correct_certificate(cert.id, 'Ahsa Rao', '{"course":" Tally Prime ","phone":"99"}', 'Wrong course', request);
  PERFORM t.is(public.correct_certificate(cert.id, 'Ahsa Rao', '{"course":"Tally Prime"}', 'Wrong course', request), request, 'a retry changes nothing');
  SELECT * INTO after FROM public.certificates WHERE id = cert.id;
  PERFORM t.is(after.recipient_data, '{"course":"Tally Prime","phone":"99","line":"Ahsa Rao has passed","copy":"Ahsa Rao"}'::jsonb, 'only the course changed');
  PERFORM t.is(ARRAY[after.serial_number, after.verification_token, after.recipient_token::text, after.recipient_name], ARRAY[cert.serial_number, cert.verification_token, cert.recipient_token::text, 'Ahsa Rao'], 'same code, QR code, link and name');
  PERFORM t.is((public.get_certificate_usage(org)->>'free_used')::int, 3, 'nothing charged');
  PERFORM t.is((SELECT p.recipient_data->>'course' FROM public.get_certificate_verification_page(cert.verification_token) AS p), 'Tally Prime', 'the printed QR code shows the new course');
  PERFORM t.is((SELECT p.recipient_data->>'course' FROM public.get_certificate_verification_page(cert.serial_number) AS p), 'Tally Prime', 'and so does the typed code');
  PERFORM t.is(public.get_recipient_certificate(cert.recipient_token)->'recipient_data'->>'course', 'Tally Prime', 'private page');

  event := public.get_certificate_lifecycle(cert.id)->'events'->0;
  PERFORM t.is(event->'corrected_details', '[{"key":"course","old":"Taly","new":"Tally Prime"}]'::jsonb, 'old and new values');
  PERFORM t.is(ARRAY[event->>'actor', event->>'reason'], ARRAY['d@details.in', 'Wrong course'], 'who and why'); PERFORM t.is(event ? 'occurred_at', true, 'when');

  PERFORM t.fails(format('SELECT public.correct_certificate(%L, ''Ahsa Rao'', ''{"course":"Tally Prime"}'', ''Again'', gen_random_uuid())', cert.id), 'PT400');
  PERFORM t.fails(format('SELECT public.correct_certificate(%L, ''Ahsa Rao'', ''{"course":" "}'', ''Blank'', gen_random_uuid())', cert.id), 'PT400');
  PERFORM t.fails(format('SELECT public.correct_certificate(%L, ''Ahsa Rao'', ''{"course":5}'', ''Number'', gen_random_uuid())', cert.id), 'PT400');
  PERFORM t.fails(format('SELECT public.correct_certificate(%L, ''Ahsa Rao'', ''{"grade":"A"}'', ''New detail'', gen_random_uuid())', cert.id), 'PT400');
  PERFORM t.fails(format('SELECT public.correct_certificate(%L, ''Ahsa Rao'', ''["course"]'', ''List'', gen_random_uuid())', cert.id), 'PT400');
  PERFORM t.fails(format('SELECT public.correct_certificate(%L, ''Ahsa Rao'', ''{"copy":"Sunil Kumar"}'', ''Swap'', gen_random_uuid())', cert.id), 'PT400');

  -- Nobody becomes another person: not by name, not in another line, not in small steps.
  UPDATE public.feature_switches SET enabled = true WHERE name = 'identity_check';
  PERFORM t.fails(format('SELECT public.correct_certificate(%L, ''Sunil Kumar'', ''{}'', ''Swap'', gen_random_uuid())', cert.id), 'PT409');
  PERFORM t.fails(format('SELECT public.correct_certificate(%L, ''Ahsa Rao'', ''{"line":"Sunil Kumar has passed"}'', ''Swap'', gen_random_uuid())', cert.id), 'PT409');
  PERFORM public.correct_certificate(cert.id, 'Asha Rao', '{"line":"Asha Rao has passed"}', 'Two letters swapped', gen_random_uuid());
  SELECT * INTO after FROM public.certificates WHERE id = cert.id;
  PERFORM t.is(ARRAY[after.recipient_name, after.recipient_data->>'line', after.recipient_data->>'copy'], ARRAY['Asha Rao', 'Asha Rao has passed', 'Asha Rao'], 'the name everywhere');
  PERFORM public.correct_certificate(cert.id, 'Asha Rao', '{"course":"Tally"}', 'Course again', gen_random_uuid());
  PERFORM t.fails(format('SELECT public.correct_certificate(%L, ''Asha Rao'', ''{"course":"Excel"}'', ''Fourth'', gen_random_uuid())', cert.id), 'PT409');

  SELECT * INTO other FROM public.certificates WHERE batch_id = batch AND recipient_name = 'Person 2';
  UPDATE public.certificates SET recipient_name = 'Asha Rao' WHERE id = other.id;
  PERFORM public.correct_certificate_name(other.id, 'आशा राव', 'In Hindi', gen_random_uuid());
  PERFORM t.fails(format('SELECT public.correct_certificate_name(%L, ''Sunil Kumar'', ''Through Hindi'', gen_random_uuid())', other.id), 'PT409');
  PERFORM public.correct_certificate_name(other.id, 'Asha Rao', 'Back to English', gen_random_uuid());
  PERFORM public.manage_certificate_lifecycle(other.id, 'revoke', 'Wrong person', gen_random_uuid());
  PERFORM public.manage_certificate_lifecycle(other.id, 'reissue', 'For the right person', gen_random_uuid(), NULL, 'Sunil Kumar');
  PERFORM t.is((SELECT count(*)::int FROM public.certificates WHERE organization_id = org AND recipient_name = 'Sunil Kumar' AND verification_token <> other.verification_token AND status = 'active'), 1, 'another person gets a new certificate and code');
  PERFORM t.is((SELECT p.status FROM public.get_certificate_verification_page(other.verification_token) AS p), 'reissued', 'and the old code says so');

  -- The history stays as written, even for the database itself. Closing an account only clears the link to the person.
  PERFORM t.fails(format('UPDATE public.certificate_lifecycle_events SET reason = ''Nicer'' WHERE id = %L', request), 'PT409');
  PERFORM t.fails(format('UPDATE public.certificate_lifecycle_events SET corrected_details = NULL WHERE id = %L', request), 'PT409');
  PERFORM t.fails(format('UPDATE public.certificate_lifecycle_events SET actor_id = %L WHERE id = %L', colleague, request), 'PT409');
  PERFORM t.fails(format('DELETE FROM public.certificate_lifecycle_events WHERE id = %L', request), 'PT409');
  UPDATE public.certificate_lifecycle_events SET actor_id = NULL WHERE id = request;

  -- A recipient's request about another detail can be approved.
  SELECT * INTO other FROM public.certificates WHERE batch_id = batch AND recipient_name = 'Person 3';
  PERFORM public.request_correction(other.recipient_token, '', 'The course is Tally Prime');
  SELECT r.id INTO report FROM public.list_certificate_reports(org) AS r;
  PERFORM public.answer_certificate_report(report, true, 'Person 3', '', gen_random_uuid(), '{"course":"Tally Prime"}');
  PERFORM t.is((SELECT recipient_data->>'course' FROM public.certificates WHERE id = other.id), 'Tally Prime', 'approved request');

  INSERT INTO public.support_staff (user_id) VALUES (helper); PERFORM t.login(helper);
  PERFORM public.support_manage_certificate(other.id, 'correct', 'Asked by phone', gen_random_uuid(), 'Persan 3');
  PERFORM t.login(a);
  PERFORM t.is(public.get_certificate_lifecycle(other.id)->'events'->0->>'actor', 'Qertiva support', 'support is not named');

  PERFORM t.login(stranger);
  PERFORM t.fails(format('SELECT public.correct_certificate(%L, ''Person 3'', ''{"course":"X"}'', ''Theft'', gen_random_uuid())', other.id), '42501');
  EXECUTE 'SET LOCAL ROLE anon';
  PERFORM t.fails(format('SELECT public.correct_certificate(%L, ''Person 3'', ''{"course":"X"}'', ''Theft'', gen_random_uuid())', other.id), '42501');
  EXECUTE 'RESET ROLE';
END $$;
ROLLBACK;
