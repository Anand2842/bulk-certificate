BEGIN;
-- Every state a certificate can be in, reached the way an issuer reaches it. The QR code and the typed code number must agree.
DO $$
DECLARE a uuid := t.person('s@states.in'); org uuid; batch uuid; dated uuid; ids uuid[]; replacement public.certificates; item record; by_qr record; by_number record;
BEGIN
  org := t.org(a, 'States Institute'); PERFORM t.login(a);
  batch := t.issue(org, 4);
  SELECT array_agg(id ORDER BY recipient_name) INTO ids FROM public.certificates WHERE batch_id = batch;
  PERFORM public.manage_certificate_lifecycle(ids[2], 'revoke', 'Issued by mistake', gen_random_uuid());
  PERFORM public.manage_certificate_lifecycle(ids[3], 'expire', 'Training is out of date', gen_random_uuid());
  PERFORM public.manage_certificate_lifecycle(ids[4], 'reissue', 'Wrong course', gen_random_uuid());
  -- An end date the issuer chose when issuing, which has now passed.
  dated := t.issue(org, 1); UPDATE public.certificates SET valid_until = now() - interval '1 day' WHERE batch_id = dated;

  PERFORM t.login(NULL); -- A visitor has no account.
  FOR item IN SELECT c.*, s.want, s.outcome FROM (VALUES (ids[1], 'active', 'valid'), (ids[2], 'revoked', 'revoked'), (ids[3], 'expired', 'expired'),
      (ids[4], 'reissued', 'reissued'), ((SELECT id FROM public.certificates WHERE batch_id = dated), 'ended', 'ended')) AS s(id, want, outcome) JOIN public.certificates AS c ON c.id = s.id LOOP
    SELECT * INTO by_qr FROM public.get_certificate_verification_page(item.verification_token);
    SELECT * INTO by_number FROM public.get_certificate_verification_page(item.serial_number);
    PERFORM t.is(by_qr.status, item.want, 'QR ' || item.want);
    PERFORM t.is(to_jsonb(by_number), to_jsonb(by_qr), 'typed agrees with QR: ' || item.want);
    PERFORM t.is(by_qr.recipient_name, item.recipient_name, 'the record stays: ' || item.want); PERFORM t.is(by_qr.org_name, 'States Institute', 'issuer stays: ' || item.want);
    -- Each check adds one row, with the answer that was shown, for both ways in.
    PERFORM public.log_certificate_verification(item.verification_token, 'phone', false); PERFORM public.log_certificate_verification(item.serial_number, 'phone', true);
    PERFORM t.is((SELECT string_agg(outcome || ':' || typed, ',' ORDER BY typed) FROM public.certificate_verifications WHERE certificate_id = item.id), item.outcome || ':false,' || item.outcome || ':true', 'recorded: ' || item.want);
  END LOOP;
  PERFORM t.is((SELECT count(*)::int FROM public.get_certificate_verification_page('QRT-2026-0000000000000000')), 0, 'unknown code');
  PERFORM t.is((SELECT count(*)::int FROM public.get_certificate_verification_page(repeat('0', 32))), 0, 'unknown QR code');

  -- The replacement answers for itself, and replacing it again does not change the first one's answer.
  SELECT c.* INTO replacement FROM public.certificates AS c JOIN public.certificate_lifecycle_events AS e ON e.replacement_certificate_id = c.id WHERE e.certificate_id = ids[4];
  PERFORM t.is((SELECT status FROM public.get_certificate_verification_page(replacement.verification_token)), 'active', 'the replacement is active');
  PERFORM t.login(a); PERFORM public.manage_certificate_lifecycle(replacement.id, 'revoke', 'Withdrawn', gen_random_uuid());
  PERFORM t.is((SELECT status FROM public.get_certificate_verification_page(replacement.verification_token)), 'revoked', 'the replacement is revoked');
  PERFORM t.is((SELECT status FROM public.get_certificate_verification_page((SELECT serial_number FROM public.certificates WHERE id = ids[4]))), 'reissued', 'the original still says replaced');
  -- An end date that passes later does not hide that a certificate was revoked or replaced.
  UPDATE public.certificates SET valid_until = now() - interval '1 day' WHERE id IN (ids[2], ids[4]);
  PERFORM t.is((SELECT string_agg(p.status, ',' ORDER BY p.status) FROM public.certificates AS c, public.get_certificate_verification_page(c.verification_token) AS p WHERE c.id IN (ids[2], ids[4])), 'reissued,revoked', 'revoked and replaced win over the end date');

  -- The records behind an answer are never deleted, not even by Qertiva's own server.
  SET CONSTRAINTS ALL IMMEDIATE; -- Otherwise Postgres refuses to empty a table for a reason of its own.
  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM t.fails(format('DELETE FROM public.certificates WHERE id = %L', ids[2]), 'PT409');
  PERFORM t.fails(format('DELETE FROM public.certificate_verifications WHERE certificate_id = %L', ids[2]), 'PT409 or 42501');
  PERFORM t.fails(format('DELETE FROM public.certificate_lifecycle_events WHERE certificate_id = %L', ids[2]), 'PT409');
  EXECUTE 'RESET ROLE';
  PERFORM t.fails('TRUNCATE public.certificates CASCADE', 'PT409');
  PERFORM t.fails('TRUNCATE public.certificate_verifications', 'PT409');
  PERFORM t.fails('TRUNCATE public.certificate_lifecycle_events', 'PT409');
  PERFORM t.fails('TRUNCATE public.print_issuances CASCADE', 'PT409');
  -- A wrong guess belongs to no certificate, so those rows can be cleared.
  PERFORM public.log_certificate_verification('QRT-2026-NOPE', 'phone', true);
  DELETE FROM public.certificate_verifications WHERE outcome = 'not_found' AND verified_at = now();
END $$;

-- Print Desk certificates: the same answers, by QR code and by code number.
DO $$
DECLARE a uuid := t.person('p@states.in'); org uuid; job uuid := gen_random_uuid(); proof uuid; item record;
BEGIN
  org := t.org(a, 'States Press');
  INSERT INTO public.print_orders (id, organization_id, created_by, event_name, organizer, vendor_name, title, event_date, due_date, paper, stock, quote, artwork_path, safe_mm, name_y, name_size, name_color, roster)
  VALUES (job, org, a, 'Fest', 'City School', 'Press', 'Winner', current_date, current_date, 'a4', '300 gsm', '-', 'x', 10, 40, 30, '#000000', '[]');
  INSERT INTO public.print_proofs (order_id, version, snapshot, print_rows, sample_path, sample_signature, expires_at) VALUES (job, 1, '[]', '[]', 'x', 'x', now()) RETURNING id INTO proof;
  FOR item IN SELECT * FROM (VALUES ('active', NULL::timestamptz, 'active', 'valid'), ('revoked', NULL, 'revoked', 'revoked'), ('reissued', NULL, 'reissued', 'reissued'), ('active', now() - interval '1 day', 'ended', 'ended')) AS s(status, ends, want, outcome) LOOP
    INSERT INTO public.print_issuances (organization_id, order_id, proof_id, page_index, attendee_id, recipient_name, serial_number, verification_token, status, valid_until)
    VALUES (org, job, proof, 0, item.want, 'Printed ' || item.want, 'PRINT-' || upper(md5('states test ' || item.want)), 'print-' || md5('states test ' || item.want)::uuid, item.status, item.ends);
    PERFORM t.is(public.verify_print_certificate('print-' || md5('states test ' || item.want)::uuid)->>'status', item.want, 'print QR ' || item.want);
    PERFORM t.is(public.verify_print_certificate('PRINT-' || upper(md5('states test ' || item.want))), public.verify_print_certificate('print-' || md5('states test ' || item.want)::uuid), 'print typed agrees with QR: ' || item.want);
    PERFORM public.log_certificate_verification('PRINT-' || upper(md5('states test ' || item.want)), 'phone', true);
    PERFORM t.is((SELECT string_agg(v.outcome, ',') FROM public.certificate_verifications AS v JOIN public.print_issuances AS i ON i.id = v.print_issuance_id WHERE i.recipient_name = 'Printed ' || item.want), item.outcome, 'print recorded: ' || item.want);
  END LOOP;
  PERFORM t.is(public.verify_print_certificate('PRINT-' || repeat('0', 32)), NULL::jsonb, 'print unknown');
END $$;
ROLLBACK;
