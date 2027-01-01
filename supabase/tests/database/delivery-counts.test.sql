BEGIN;
-- D1 The numbers for a batch, and stopping for good, whatever happens to the address later.
DO $$
DECLARE a uuid := t.person('o@counts.in'); org uuid; batch uuid; later uuid; mail jsonb; r jsonb; person uuid[]; letter uuid[]; n integer; token uuid;
BEGIN
  org := t.org(a, 'Counting Institute'); PERFORM t.login(a);
  batch := t.issue(org, 8, NULL, gen_random_uuid(), 'p%s@counts.example');
  SELECT array_agg(id ORDER BY recipient_name) INTO person FROM public.certificates WHERE batch_id = batch;
  -- Person 8 opened the certificate from a link the institute shared, before any email.
  INSERT INTO public.certificate_verifications (certificate_id, event_type, verified_at) VALUES (person[8], 'certificate_view', now() - interval '1 hour');
  PERFORM public.queue_certificate_emails(batch);
  mail := public.claim_certificate_emails();
  PERFORM public.finish_certificate_emails((mail->>'group_id')::uuid, (SELECT jsonb_agg(jsonb_build_object('id', e->>'id', 'provider_id',
    CASE WHEN e->>'email' <> 'p7@counts.example' THEN 'p' END, 'detail', 'Address not accepted')) FROM jsonb_array_elements(mail->'emails') AS e));
  SELECT array_agg(e.id ORDER BY e.email) INTO letter FROM public.certificate_emails AS e WHERE e.batch_id = batch;

  FOR n IN 1..5 LOOP PERFORM public.record_email_event(letter[n], 'p', 'delivered', NULL, false); END LOOP;
  PERFORM public.record_email_activity(letter[1], 'opened'); PERFORM public.record_email_activity(letter[1], 'opened');
  PERFORM public.record_email_activity(letter[2], 'clicked');
  PERFORM public.log_recipient_event((SELECT recipient_token FROM public.certificates WHERE id = person[3]), 'certificate_view');
  PERFORM public.record_email_event(letter[5], 'p', 'complained', NULL, true);
  PERFORM public.record_email_event(letter[6], 'p', 'bounced', 'Unknown user', true);
  -- Person 7's email never left. They opened the certificate another way.
  PERFORM public.log_recipient_event((SELECT recipient_token FROM public.certificates WHERE id = person[7]), 'certificate_view');
  PERFORM t.is(public.get_batch_email_report(batch) ?| ARRAY['opened', 'clicked'], false, 'opens and clicks come with Growth');
  INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'growth');
  r := public.get_batch_email_report(batch);
  PERFORM t.is(r - ARRAY['scheduled', 'scheduled_for', 'reminders', 'suspended', 'unwritten', 'blocked'],
    '{"sent":7,"delivered":5,"bounced":1,"complained":1,"opened":3,"clicked":2}'::jsonb, 'each person once, and only what the email did');

  -- Revoking someone must not hide the person whose email still has to go.
  PERFORM t.is((r->>'unwritten')::int, 1, 'person 7 is still to be written to');
  PERFORM public.manage_certificate_lifecycle(person[1], 'revoke', 'Mistake', gen_random_uuid());
  PERFORM t.is((public.get_batch_email_report(batch)->>'unwritten')::int, 1, 'also after another one is revoked');

  -- The email went to a wrong address, which was then corrected. The stranger presses stop.
  UPDATE public.certificates SET recipient_email = 'right@counts.example' WHERE id = person[4];
  PERFORM t.is(public.get_email_choice(letter[4])->>'org_name', 'Counting Institute', 'the link in the email opens');
  PERFORM t.is(public.stop_certificate_emails(letter[4]), true, 'stopped');
  PERFORM t.is((SELECT string_agg(email, ',') FROM public.email_opt_outs WHERE organization_id = org), 'p4@counts.example', 'the address the email went to, not the corrected one');
  PERFORM t.is((public.get_email_choice(letter[4])->>'stopped')::boolean, true, 'says so');
  PERFORM t.is((public.queue_certificate_emails(NULL, person[4])->>'queued')::int, 1, 'the corrected address still gets its certificate');
  PERFORM t.is((public.queue_certificate_emails(NULL, person[2], 'P4@Counts.example ')->>'suppressed')::int, 1, 'the stranger gets nothing, for any certificate');
  n := (public.queue_certificate_emails(batch)->>'queued')::int;
  PERFORM t.is(n, 1, 'the batch: person 7 again'); r := public.get_batch_email_report(batch);
  PERFORM t.is((r->>'unwritten')::int, 0, 'nobody left');
  later := t.issue(org, 6, NULL, gen_random_uuid(), 'p%s@counts.example'); r := public.get_batch_email_report(later);
  PERFORM t.is((r->>'unwritten')::int, 3, 'persons 1, 2 and 3'); PERFORM t.is((r->>'blocked')::int, 3, '4 stopped, 5 reported spam, 6 bounced');
  PERFORM t.is((public.queue_certificate_emails(later)->>'queued')::int, 3, 'as promised');
  PERFORM public.stop_certificate_emails(letter[4]);
  PERFORM t.is((SELECT count(*)::int FROM public.email_opt_outs WHERE organization_id = org), 1, 'pressing twice is the same');
  DELETE FROM public.certificate_emails WHERE status = 'queued';

  -- A copy does not go to someone who stopped.
  PERFORM t.fails(format('SELECT public.queue_certificate_emails(NULL, %L, _cc => ''P4@counts.example'')', person[3]), 'PT409');
  PERFORM public.queue_certificate_emails(NULL, person[3], _cc => 'office@counts.example');
  INSERT INTO public.email_suppressions VALUES ('office@counts.example', 'complained'); -- while it waits
  mail := public.claim_certificate_emails();
  PERFORM t.is(mail->'emails'->0->>'email', 'p3@counts.example', 'the recipient is written to');
  PERFORM t.is(mail->'emails'->0->>'cc', NULL::text, 'without the copy');
  PERFORM public.release_certificate_emails((mail->>'group_id')::uuid); DELETE FROM public.certificate_emails WHERE status = 'queued';

  -- The provider was down, and someone stopped before the next try.
  later := t.issue(org, 2, NULL, gen_random_uuid(), 'q%s@counts.example');
  PERFORM public.queue_certificate_emails(later); mail := public.claim_certificate_emails();
  PERFORM t.is(jsonb_array_length(mail->'emails'), 2, 'two in the group');
  PERFORM public.stop_certificate_emails((mail->'emails'->0->>'id')::uuid);
  UPDATE public.certificate_emails SET lease_until = now() - interval '1 second' WHERE batch_id = later;
  r := public.claim_certificate_emails();
  PERFORM t.is(r->>'group_id', mail->>'group_id', 'the same group'); PERFORM t.is(jsonb_array_length(r->'emails'), 1, 'without the one who stopped');
  PERFORM public.stop_certificate_emails((r->'emails'->0->>'id')::uuid);
  UPDATE public.certificate_emails SET lease_until = now() - interval '1 second' WHERE batch_id = later AND status = 'sending';
  PERFORM t.is(public.claim_certificate_emails(), NULL::jsonb, 'an empty group is not sent');

  -- The private certificate link stops its current address, and a made-up link stops nothing.
  SELECT recipient_token INTO token FROM public.certificates WHERE id = person[3];
  PERFORM t.is(public.stop_certificate_emails(token), true, 'by certificate link');
  PERFORM t.is(public.stop_certificate_emails(gen_random_uuid()), false, 'unknown link'); PERFORM t.is(public.get_email_choice(gen_random_uuid()), NULL::jsonb, 'unknown link');
END $$;

-- Nobody outside the database can undo a stop or read who stopped.
DO $$
DECLARE role text;
BEGIN
  FOREACH role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    EXECUTE format('SET LOCAL ROLE %I', role);
    PERFORM t.fails('DELETE FROM public.email_opt_outs', '42501'); PERFORM t.fails('DELETE FROM public.email_suppressions', '42501');
    PERFORM t.fails('SELECT * FROM public.email_opt_outs', '42501');
    PERFORM t.fails('SELECT * FROM public.email_link_target(gen_random_uuid())', '42501');
    EXECUTE 'RESET ROLE';
  END LOOP;
END $$;
ROLLBACK;
