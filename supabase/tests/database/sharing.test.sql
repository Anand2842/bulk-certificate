BEGIN;
-- W1 Names that may and may not be corrected.
DO $$
DECLARE pair text[];
BEGIN
  FOREACH pair SLICE 1 IN ARRAY ARRAY[['Sita Rao','Seeta Rao'],['Asha Rao','Asha Patil'],['Mohd Irfan','Mohammed Irfan'],['Rao Asha','Asha Rao'],['Priya','Priyanka Shah'],
    ['K. Ramesh','Ramesh Kumar'],['Dr. Anil Mehta','Anil Mehta'],['ASHA RAO','Asha Rao'],['आशा राव','आशा रावल'],['Asha Rao','आशा राव'],['Vikas','Vikash']] LOOP
    PERFORM t.is(public.same_person(pair[1], pair[2]), true, pair[1] || ' to ' || pair[2]);
  END LOOP;
  FOREACH pair SLICE 1 IN ARRAY ARRAY[['Asha Rao','Ravi Rao'],['Asha Rao','Ravi Kumar'],['Sunita Devi','Anita Sharma'],['Asha Rao','Ravi Asher'],['Rahul Shah','Neha Shah'],['आशा राव','रवि राव'],['100%','Asha']] LOOP
    PERFORM t.is(public.same_person(pair[1], pair[2]), pair[1] = '100%', pair[1] || ' to ' || pair[2]);
  END LOOP;
END $$;

DO $$
DECLARE a uuid := t.person('w@share.in'); org uuid := t.org(a, 'Share Institute'); batch uuid; cert public.certificates; report uuid; mail jsonb;
BEGIN
  PERFORM t.login(a); batch := t.issue(org, 3, NULL, gen_random_uuid(), 'r%s@example.com');
  SELECT * INTO cert FROM public.certificates WHERE batch_id = batch AND recipient_name = 'Person 1';

  -- Visitors are counted only once offers are switched on.
  PERFORM public.log_certificate_verification((SELECT serial_number FROM public.certificates WHERE batch_id = batch AND recipient_name = 'Person 2'), 'Mozilla/5.0 (Windows NT 10.0)');
  PERFORM t.is((SELECT count(visitor)::int FROM public.certificate_verifications WHERE certificate_id IN (SELECT id FROM public.certificates WHERE batch_id = batch)), 0, 'nobody is counted while it is off');
  UPDATE public.feature_switches SET enabled = true WHERE name = 'scan_offers';

  -- Each platform is counted on its own, and only real ones.
  EXECUTE 'SET LOCAL ROLE anon';
  PERFORM public.log_recipient_share(cert.recipient_token, 'whatsapp'); PERFORM public.log_recipient_share(cert.recipient_token, 'linkedin_profile');
  PERFORM public.log_recipient_share(cert.recipient_token, 'myspace'); PERFORM public.log_recipient_share(gen_random_uuid(), 'whatsapp');
  PERFORM set_config('request.headers', '{"cf-connecting-ip":"198.51.100.9"}', true);
  PERFORM public.log_certificate_verification(cert.verification_token, 'Mozilla/5.0 (iPhone) Mobile', false, 'Pune', 'Maharashtra');
  PERFORM public.log_certificate_verification(cert.verification_token, 'Mozilla/5.0 (iPhone) Mobile', false, 'Pune', 'Maharashtra');
  PERFORM public.log_certificate_verification(cert.serial_number, 'Mozilla/5.0 (Windows NT 10.0)'); -- as an older page sends it
  EXECUTE 'RESET ROLE';
  PERFORM t.is((SELECT string_agg(event_type || '/' || platform, ',' ORDER BY platform) FROM public.certificate_verifications WHERE certificate_id = cert.id AND platform IS NOT NULL), 'linkedin/linkedin_profile,share/whatsapp', 'shares');
  PERFORM t.is((SELECT string_agg(device || ':' || n, ',' ORDER BY device) FROM (SELECT device, count(*) AS n FROM public.certificate_verifications WHERE event_type = 'verification' AND certificate_id = cert.id GROUP BY 1) AS d), 'computer:1,phone:2', 'devices');
  PERFORM t.is((SELECT count(DISTINCT visitor)::int FROM public.certificate_verifications WHERE certificate_id = cert.id AND event_type = 'verification'), 2, 'one person came twice');
  UPDATE public.certificate_verifications SET verified_at = now() - interval '14 months' WHERE certificate_id = cert.id AND device = 'phone';
  PERFORM t.is(public.clear_old_scan_details(), 2, 'old details cleared');
  PERFORM t.is((SELECT count(*)::int FROM public.certificate_verifications WHERE certificate_id = cert.id AND device = 'phone' AND city IS NULL AND visitor IS NULL), 2, 'the checks still count');

  -- A request: asked, told to the issuer, approved, told to the recipient.
  EXECUTE 'SET LOCAL ROLE anon';
  PERFORM public.request_correction(cert.recipient_token, 'Persona 1', NULL);
  PERFORM t.fails(format('SELECT public.answer_certificate_report(%L, true, ''X'', NULL, %L)', gen_random_uuid(), gen_random_uuid()), '42501');
  EXECUTE 'RESET ROLE';
  PERFORM t.is((SELECT count(*)::int FROM public.issuer_emails WHERE kind = 'correction_request' AND data->>'code' = cert.serial_number), 1, 'the issuer is told');
  SELECT id INTO report FROM public.list_certificate_reports(org);
  PERFORM t.is((SELECT requested_name FROM public.list_certificate_reports(org)), 'Persona 1', 'the name asked for');
  PERFORM t.is(public.answer_certificate_report(report, true, 'Persona 1', NULL, gen_random_uuid()), true, 'approved and told');
  PERFORM t.is((SELECT recipient_name FROM public.certificates WHERE id = cert.id), 'Persona 1', 'corrected');
  UPDATE public.certificate_emails SET status = 'failed' WHERE organization_id <> org AND status IN ('queued', 'sending'); -- a real email waiting on live is not part of this
  mail := public.claim_certificate_emails();
  PERFORM t.is((mail->'emails'->0->>'corrected')::boolean, true, 'the email says corrected');
  PERFORM t.fails(format('SELECT public.answer_certificate_report(%L, false, NULL, ''No'', NULL)', report), '42501');

  -- Declined, with a reason.
  PERFORM public.request_correction(cert.recipient_token, NULL, 'Give me distinction');
  SELECT id INTO report FROM public.list_certificate_reports(org);
  PERFORM t.fails(format('SELECT public.answer_certificate_report(%L, false, NULL, '' '', NULL)', report), 'PT400');
  PERFORM public.answer_certificate_report(report, false, NULL, 'The register says pass', NULL);
  PERFORM t.is((SELECT kind || ':' || note FROM public.certificate_emails WHERE certificate_id = cert.id AND kind = 'request_declined'), 'request_declined:The register says pass', 'the reason goes to the recipient');

  -- With the check on, a certificate cannot be passed to someone else, by either route.
  UPDATE public.feature_switches SET enabled = true WHERE name = 'identity_check';
  PERFORM t.fails(format('SELECT public.correct_certificate_name(%L, ''Ravi Kumar'', ''Swap'', gen_random_uuid())', cert.id), 'PT409');
  PERFORM public.request_correction(cert.recipient_token, 'Ravi Kumar', NULL); SELECT id INTO report FROM public.list_certificate_reports(org);
  PERFORM t.fails(format('SELECT public.answer_certificate_report(%L, true, ''Ravi Kumar'', NULL, gen_random_uuid())', report), 'PT409');
  PERFORM t.is((SELECT count(*)::int FROM public.list_certificate_reports(org)), 1, 'the request is still open');
END $$;
ROLLBACK;
