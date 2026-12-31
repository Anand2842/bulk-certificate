BEGIN;
DO $$
DECLARE a uuid := t.person('owner@batch.in'); m uuid := t.person('member@batch.in'); staff uuid := t.person('help@batch.in');
  org uuid; test_org uuid; batch uuid; practice uuid; empty uuid; ids uuid[]; who text; cert public.certificates; job uuid := gen_random_uuid(); proof uuid; press uuid := gen_random_uuid(); n integer; said text;
BEGIN
  INSERT INTO public.support_staff (user_id) VALUES (staff);
  org := t.org(a, 'Batch Institute'); PERFORM t.login(a); batch := t.issue(org, 4);
  INSERT INTO public.organization_members (organization_id, user_id, role) VALUES (org, m, 'member');
  SELECT array_agg(id ORDER BY recipient_name) INTO ids FROM public.certificates WHERE batch_id = batch;

  -- The issuer, support staff and Qertiva's own server are all refused, and nothing is lost.
  FOREACH who IN ARRAY ARRAY['issuer', 'server', 'database'] LOOP
    IF who = 'issuer' THEN EXECUTE 'SET LOCAL ROLE authenticated'; ELSIF who = 'server' THEN EXECUTE 'SET LOCAL ROLE service_role'; END IF;
    BEGIN DELETE FROM public.certificate_batches WHERE id = batch; RAISE EXCEPTION '% deleted an issued batch', who;
    EXCEPTION WHEN SQLSTATE 'PT409' THEN GET STACKED DIAGNOSTICS said = MESSAGE_TEXT; END;
    PERFORM t.is(said, 'This batch has issued certificates, so it cannot be deleted. You can revoke, end or reissue its certificates instead.', who);
    PERFORM t.fails(format('DELETE FROM public.certificates WHERE batch_id = %L', batch), 'PT409');
    PERFORM t.fails(format('UPDATE public.certificates SET batch_id = NULL WHERE batch_id = %L', batch), 'PT409 or 42501'); -- moving them out first
    PERFORM t.fails(format('DELETE FROM public.organizations WHERE id = %L', org), 'PT409 or 23503');
    EXECUTE 'RESET ROLE';
  END LOOP;
  SET CONSTRAINTS ALL IMMEDIATE;
  PERFORM t.fails('TRUNCATE public.certificate_batches CASCADE', 'PT409');
  PERFORM t.login(staff); EXECUTE 'SET LOCAL ROLE authenticated';
  DELETE FROM public.certificate_batches WHERE id = batch; GET DIAGNOSTICS n = ROW_COUNT; PERFORM t.is(n, 0, 'support staff cannot reach it');
  EXECUTE 'RESET ROLE'; PERFORM t.login(m); EXECUTE 'SET LOCAL ROLE authenticated';
  DELETE FROM public.certificate_batches WHERE id = batch; GET DIAGNOSTICS n = ROW_COUNT; PERFORM t.is(n, 0, 'a member who is not an admin cannot either');
  EXECUTE 'RESET ROLE'; PERFORM t.login(a);
  PERFORM t.is((SELECT count(*)::int FROM public.certificates WHERE batch_id = batch), 4, 'all kept in their batch');

  -- Revoke, end and reissue still work, for the issuer and for support, and the batch stays blocked.
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.manage_certificate_lifecycle(ids[1], 'revoke', 'Wrong person', gen_random_uuid());
  PERFORM public.manage_certificate_lifecycle(ids[2], 'expire', 'Course ended', gen_random_uuid());
  PERFORM public.manage_certificate_lifecycle(ids[3], 'reissue', 'Lost', gen_random_uuid());
  EXECUTE 'RESET ROLE'; PERFORM t.login(staff); EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.support_manage_certificate(ids[4], 'revoke', 'Asked by owner', gen_random_uuid());
  EXECUTE 'RESET ROLE'; PERFORM t.login(a);
  PERFORM t.is((SELECT string_agg(status, ',' ORDER BY recipient_name) FROM public.certificates WHERE id = ANY (ids)), 'revoked,expired,reissued,revoked', 'statuses');
  PERFORM t.fails(format('DELETE FROM public.certificate_batches WHERE id = %L', batch), 'PT409');

  -- A batch that issued nothing can still be deleted by its admin.
  INSERT INTO public.certificate_batches (organization_id, template_id, name, created_by) SELECT org, id, 'Empty', a FROM public.templates WHERE organization_id = org LIMIT 1 RETURNING id INTO empty;
  EXECUTE 'SET LOCAL ROLE authenticated';
  DELETE FROM public.certificate_batches WHERE id = empty; GET DIAGNOSTICS n = ROW_COUNT; PERFORM t.is(n, 1, 'empty batch deleted');

  -- Clearing test data: support only, test organisations only, and only if marked before it issued anything.
  PERFORM t.fails(format('SELECT public.support_clear_test_data(%L, ''Clean up'', %L)', org, press), '42501');
  EXECUTE 'RESET ROLE'; EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM t.fails(format('SELECT public.support_clear_test_data(%L, ''Clean up'', %L)', org, press), '42501');
  EXECUTE 'RESET ROLE'; PERFORM t.login(staff);
  PERFORM t.fails(format('SELECT public.support_clear_test_data(%L, ''Clean up'', %L)', org, press), 'PT409');
  PERFORM public.support_set_test_organization(org, true, 'Trying to wipe it');
  UPDATE public.support_actions SET created_at = now() + interval '1 minute' WHERE organization_id = org AND action = 'set_test_organization';
  PERFORM t.fails(format('SELECT public.support_clear_test_data(%L, ''Clean up'', %L)', org, press), 'PT409');
  PERFORM t.is((SELECT count(*)::int FROM public.certificates WHERE organization_id = org), 5, 'a real organisation keeps everything');

  test_org := t.org(a, 'Practice'); PERFORM public.support_set_test_organization(test_org, true, 'For practice');
  PERFORM t.login(a); practice := t.issue(test_org, 3, NULL, gen_random_uuid(), 'p%s@batch.in');
  PERFORM public.queue_certificate_emails(_batch_id => practice);
  SELECT * INTO cert FROM public.certificates WHERE batch_id = practice ORDER BY recipient_name LIMIT 1;
  PERFORM public.manage_certificate_lifecycle(cert.id, 'reissue', 'Practice', gen_random_uuid());
  PERFORM public.log_certificate_verification(cert.verification_token, 'phone');
  INSERT INTO public.print_orders (id, organization_id, created_by, event_name, organizer, vendor_name, title, event_date, due_date, paper, stock, quote, artwork_path, safe_mm, name_y, name_size, name_color, roster)
  VALUES (job, test_org, a, 'Fest', 'Practice', 'Press', 'Winner', current_date, current_date, 'a4', '-', '-', 'x', 10, 40, 30, '#000000', '[]');
  INSERT INTO public.print_proofs (order_id, version, snapshot, print_rows, sample_path, sample_signature, expires_at) VALUES (job, 1, '[]', '[]', 'x', 'x', now()) RETURNING id INTO proof;
  INSERT INTO public.print_issuances (organization_id, order_id, proof_id, page_index, attendee_id, recipient_name, serial_number, verification_token)
  VALUES (test_org, job, proof, 0, '1', 'Practice Person', 'PRINT-BATCH-1', 'print-batch-1');
  PERFORM public.log_certificate_verification('print-batch-1', 'phone');
  PERFORM t.fails(format('DELETE FROM public.certificate_batches WHERE id = %L', practice), 'PT409'); -- its issuer still cannot
  PERFORM t.login(staff); EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.support_clear_test_data(test_org, 'Practice over', press);
  PERFORM public.support_clear_test_data(test_org, 'Practice over', press);
  EXECUTE 'RESET ROLE'; SET CONSTRAINTS ALL IMMEDIATE;
  PERFORM t.is((SELECT count(*)::int FROM public.certificates WHERE organization_id = test_org) + (SELECT count(*)::int FROM public.certificate_batches WHERE organization_id = test_org)
    + (SELECT count(*)::int FROM public.print_orders WHERE organization_id = test_org) + (SELECT count(*)::int FROM public.print_issuances WHERE organization_id = test_org), 0, 'test data cleared');
  PERFORM t.is((SELECT count(*)::int FROM public.templates WHERE organization_id = test_org), 1, 'its design stays');
  PERFORM t.is((SELECT detail->>'certificates' || '/' || (detail->>'printed') FROM public.support_actions WHERE id = press), '4/1', 'recorded once, with what went');
  PERFORM t.is((SELECT count(*)::int FROM public.certificates WHERE organization_id = org), 5, 'the real organisation is untouched');

  -- The exception closes again behind it.
  PERFORM t.fails(format('DELETE FROM public.certificate_batches WHERE id = %L', batch), 'PT409');
  PERFORM t.fails(format('DELETE FROM public.certificate_lifecycle_events WHERE certificate_id = %L', ids[1]), 'PT409');
  PERFORM t.is((SELECT p.status FROM public.certificates AS c, public.get_certificate_verification_page(c.verification_token) AS p WHERE c.id = ids[1]), 'revoked', 'still answers its QR code');
END $$;
ROLLBACK;
