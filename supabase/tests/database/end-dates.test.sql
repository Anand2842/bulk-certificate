BEGIN;
DO $$
DECLARE a uuid := t.person('a@ends.in'); b uuid := t.person('b@ends.in'); org uuid; batch uuid; auto uuid; c1 public.certificates; ids uuid[]; soon timestamptz := now() + interval '29 days'; balance jsonb; n integer;
BEGIN
  org := t.org(a, 'End Institute'); PERFORM t.org(b, 'Other'); PERFORM t.login(a);
  batch := t.issue(org, 4, NULL, gen_random_uuid(), 'p%s@ends.in'); auto := t.issue(org, 1);
  UPDATE public.certificates SET valid_until = soon WHERE batch_id = batch; SELECT * INTO c1 FROM public.certificates WHERE batch_id = batch AND recipient_name = 'Person 1';
  INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'growth');

  PERFORM t.is(public.run_end_dates(), 0, 'off means off'); UPDATE public.feature_switches SET enabled = true WHERE name = 'end_date_reminders';
  -- One email for the four of them, once.
  PERFORM t.is(public.run_end_dates(), 4, 'four noted'); PERFORM t.is(public.run_end_dates(), 0, 'not again');
  PERFORM t.is((SELECT string_agg(data->>'count' || ' in ' || (data->>'days'), ',') FROM public.issuer_emails WHERE kind = 'ending'), '4 in 30', 'one email to the issuer');
  PERFORM t.is((SELECT count(*)::integer FROM public.certificate_emails WHERE kind = 'ending'), 0, 'recipients hear nothing unless the issuer chose it');
  PERFORM t.is((SELECT count(*)::integer FROM public.list_ending_certificates(org)), 4, 'listed on the dashboard');
  PERFORM t.login(b); PERFORM t.is((SELECT count(*)::integer FROM public.list_ending_certificates(org)), 0, 'not for others'); PERFORM t.fails(format('SELECT public.extend_certificates(%L, now() + interval ''1 year'', ''x'', NULL, %L)', org, batch), '42501'); PERFORM t.login(a);

  -- Extending is free, keeps the code, and is in the history.
  balance := (SELECT to_jsonb(s) FROM public.free_allowance_state(a, 'End Institute') AS s);
  PERFORM t.fails(format('SELECT public.extend_certificates(%L, now() - interval ''1 day'', ''x'', NULL, %L)', org, batch), 'PT400');
  PERFORM t.fails(format('SELECT public.extend_certificates(%L, now() + interval ''1 year'', '' '', NULL, %L)', org, batch), 'PT400');
  PERFORM t.is(public.extend_certificates(org, now() + interval '1 day', 'Earlier', ARRAY[c1.id]), 0, 'never earlier');
  PERFORM t.is(public.extend_certificates(org, now() + interval '1 year', 'Refresher done', ARRAY[c1.id]), 1, 'one extended');
  PERFORM t.is((SELECT to_jsonb(s) FROM public.free_allowance_state(a, 'End Institute') AS s), balance, 'no credit used');
  PERFORM t.is((SELECT serial_number || verification_token FROM public.certificates WHERE id = c1.id), c1.serial_number || c1.verification_token, 'same code and QR');
  PERFORM t.is((public.get_certificate_lifecycle(c1.id)->'events'->0->>'previous_end')::timestamptz, soon, 'the old date is kept');
  -- A reminder for the new date starts again.
  UPDATE public.email_settings SET remind_ending = true WHERE organization_id = org; INSERT INTO public.email_settings (organization_id, remind_ending) VALUES (org, true) ON CONFLICT DO NOTHING;
  UPDATE public.certificates SET valid_until = now() + interval '5 days' WHERE id = c1.id; PERFORM t.is(public.run_end_dates(), 1, 'the 7-day one only');
  PERFORM t.is((SELECT days_left FROM public.certificate_emails WHERE kind = 'ending'), 7, 'and now the recipient hears');
  -- A revoked certificate gets no reminder and cannot be extended.
  PERFORM public.manage_certificate_lifecycle(c1.id, 'revoke', 'Wrong', gen_random_uuid()); UPDATE public.certificates SET valid_until = now() + interval '12 hours' WHERE id = c1.id;
  PERFORM t.is(public.run_end_dates(), 0, 'none for a revoked one'); PERFORM t.is(public.extend_certificates(org, NULL, 'x', ARRAY[c1.id]), 0, 'nor an extension');

  -- The rule for a batch moves the date by itself.
  UPDATE public.certificates SET valid_until = now() + interval '2 hours' WHERE batch_id = auto; PERFORM public.set_auto_extend(auto, 12); PERFORM t.is(public.run_end_dates(), 0, 'no reminder');
  PERFORM t.is((SELECT valid_until > now() + interval '11 months' FROM public.certificates WHERE batch_id = auto), true, 'extended by a year');

  -- After the end: the record stays, and the page can ask for a renewal.
  SELECT array_agg(id) INTO ids FROM public.certificates WHERE batch_id = batch AND status = 'active'; UPDATE public.certificates SET valid_until = now() - interval '1 hour' WHERE id = ids[1];
  PERFORM t.is(public.can_request_renewal(ids[1]), true, 'ended'); PERFORM t.is(public.can_request_renewal(ids[2]), false, 'not ended'); PERFORM t.is(public.can_request_renewal(c1.id), false, 'revoked');
  PERFORM t.fails(format('SELECT public.request_renewal(%L, ''Asha'', ''9876543210'', '''')', ids[1]), 'PT400'); PERFORM t.fails(format('SELECT public.request_renewal(%L, ''Asha'', ''9876543210'', ''Yes, End Institute'')', ids[2]), 'PT409');
  PERFORM public.request_renewal(ids[1], 'Asha', '9876543210', 'Yes, End Institute may contact me'); PERFORM public.request_renewal(ids[1], 'Asha', '9876543210', 'Yes, End Institute may contact me');
  PERFORM t.is((SELECT count(*)::integer FROM public.scan_leads WHERE offer_id IS NULL AND organization_id = org), 1, 'one enquiry'); 
  PERFORM t.is((SELECT status FROM public.get_certificate_verification_page((SELECT serial_number FROM public.certificates WHERE id = ids[1]))), 'ended', 'still verifiable');
  PERFORM t.is(public.extend_certificates(org, now() + interval '1 year', 'Renewed', ARRAY[ids[1]]), 1, 'an ended one can be extended'); PERFORM t.is((SELECT status FROM public.get_certificate_verification_page((SELECT serial_number FROM public.certificates WHERE id = ids[1]))), 'active', 'and is valid again');
END $$;
ROLLBACK;
