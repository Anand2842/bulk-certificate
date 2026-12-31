BEGIN;
DO $$
DECLARE a uuid := t.person('owner@keep.in'); staff uuid := t.person('help@qertiva.in'); org uuid; other uuid; batch uuid; empty uuid;
  cert public.certificates; page record; press uuid := gen_random_uuid(); print_order uuid := gen_random_uuid(); proof uuid; state text;
BEGIN
  org := t.org(a, 'Keep Academy'); PERFORM t.login(a); batch := t.issue(org, 3, NULL, gen_random_uuid(), 'person%s@else.in');
  SELECT * INTO cert FROM public.certificates WHERE batch_id = batch ORDER BY recipient_name LIMIT 1;

  -- No route removes an issued certificate, whatever its state and whoever asks.
  FOREACH state IN ARRAY ARRAY['active', 'expired', 'revoked'] LOOP
    UPDATE public.certificates SET status = state WHERE id = cert.id;
    PERFORM t.fails(format('DELETE FROM public.certificates WHERE id = %L', cert.id), 'PT409');
  END LOOP;
  PERFORM t.fails(format('UPDATE public.certificates SET status = ''draft'' WHERE id = %L', cert.id), 'P0001');
  PERFORM t.fails(format('DELETE FROM public.certificate_batches WHERE id = %L', batch), 'PT409');
  PERFORM t.fails(format('DELETE FROM public.organizations WHERE id = %L', org), 'PT409 or 23503');
  PERFORM t.fails(format('DELETE FROM auth.users WHERE id = %L', a), 'PT409 or 23503'); -- whichever link is checked first
  PERFORM t.is((SELECT count(*)::int FROM public.certificates WHERE batch_id = batch), 3, 'all kept');

  INSERT INTO public.print_orders (id, organization_id, created_by, event_name, organizer, vendor_name, title, event_date, due_date, paper, stock, quote, artwork_path, safe_mm, name_y, name_size, name_color, roster)
  VALUES (print_order, org, a, 'Fest', 'Keep Academy', 'Press', 'Winner', current_date, current_date, 'a4', '300 gsm', '-', 'x', 10, 40, 30, '#000000', '[{"recipient_name": "Printed Person", "email": "printed@else.in"}]');
  INSERT INTO public.print_proofs (order_id, version, snapshot, print_rows, sample_path, sample_signature, expires_at) VALUES (print_order, 1, '[]', '[]', 'x', 'x', now()) RETURNING id INTO proof;
  INSERT INTO public.print_issuances (organization_id, order_id, proof_id, page_index, attendee_id, recipient_name, serial_number, verification_token)
  VALUES (org, print_order, proof, 0, '1', 'Printed Person', 'QRT-PRINT-1', 'print-token-1');
  PERFORM t.fails(format('DELETE FROM public.print_orders WHERE id = %L', print_order), 'PT409');

  -- A batch that issued nothing can still be cleared away.
  INSERT INTO public.certificate_batches (organization_id, template_id, name, created_by) VALUES (org, cert.template_id, 'Empty', a) RETURNING id INTO empty;
  DELETE FROM public.certificate_batches WHERE id = empty;
  PERFORM t.is((SELECT count(*)::int FROM public.certificate_batches WHERE id = empty), 0, 'empty batch removed');

  -- Closing the account takes the personal details and leaves the proof.
  UPDATE auth.users SET phone = '919999999999', raw_user_meta_data = '{"full_name": "Owner Person"}', encrypted_password = 'x' WHERE id = a;
  INSERT INTO auth.sessions (id, user_id) VALUES (gen_random_uuid(), a);
  PERFORM public.queue_certificate_emails(_batch_id => batch);
  other := t.org(a, 'Second Academy');
  PERFORM t.fails(format('SELECT public.support_close_account(%L, ''Asked by owner'', %L)', org, press), '42501');
  INSERT INTO public.support_staff (user_id) VALUES (staff); PERFORM t.login(staff);
  PERFORM t.fails(format('SELECT public.support_close_account(%L, '''', %L)', org, press), '23514');
  PERFORM public.support_close_account(org, 'Asked by owner', press);
  PERFORM public.support_close_account(org, 'Asked by owner', press);
  PERFORM t.is((SELECT count(*)::int FROM auth.users WHERE id = a AND email LIKE 'closed-%@account.invalid' AND phone IS NULL
    AND raw_user_meta_data = '{}' AND encrypted_password = '' AND banned_until > now()), 1, 'account emptied');
  PERFORM t.is((SELECT count(*)::int FROM auth.sessions WHERE user_id = a), 0, 'signed out');
  PERFORM t.is((SELECT count(*)::int FROM public.organization_members WHERE organization_id IN (org, other)), 0, 'no members');
  PERFORM t.is((SELECT count(*)::int FROM public.certificates WHERE organization_id = org AND recipient_email IS NOT NULL), 0, 'recipient emails gone');
  PERFORM t.is((SELECT count(*)::int FROM public.certificate_emails WHERE organization_id = org), 0, 'nothing left to send');
  PERFORM t.is((SELECT count(*)::int FROM public.support_actions WHERE id = press), 1, 'audited once');

  PERFORM t.is((SELECT roster FROM public.print_orders WHERE id = print_order), '[]'::jsonb, 'print list emptied');

  PERFORM t.login(NULL);
  PERFORM t.is(public.verify_print_certificate('print-token-1')->>'recipient_name', 'Printed Person', 'printed certificate still verifies');
  FOR cert IN SELECT * FROM public.certificates WHERE batch_id = batch LOOP
    SELECT * INTO page FROM public.get_certificate_verification_page(cert.verification_token);
    PERFORM t.is(page.recipient_name, cert.recipient_name, 'still verifies');
    PERFORM t.is(page.status, cert.status, 'true status');
    PERFORM t.is(page.org_name, 'Keep Academy', 'issuer still named');
  END LOOP;
END $$;
ROLLBACK;
