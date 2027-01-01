BEGIN;
-- D2 Outreach has its own stops, limits and pause. Certificate emails go on whatever happens to it.
DO $$
DECLARE a uuid := t.person('o@lanes.in'); helper uuid := t.person('help@lanes.in'); org uuid; batch uuid; later uuid; third uuid; r jsonb; mail jsonb; one uuid; n integer;
BEGIN
  org := t.org(a, 'Two Lanes Institute'); PERFORM t.login(a);
  batch := t.issue(org, 6, NULL, gen_random_uuid(), 'p%s@lanes.example');
  INSERT INTO public.support_staff (user_id) VALUES (helper);
  PERFORM t.fails('SELECT public.clear_outreach(ARRAY[''x@y.example''])', '42501'); PERFORM t.fails('SELECT public.record_outreach_stop(''x@y.example'', ''complained'')', '42501');
  PERFORM t.fails('SELECT public.support_outreach()', '42501'); PERFORM t.fails('SELECT public.support_set_outreach(true, 5, ''Mine now'')', '42501');
  PERFORM t.login(helper);
  PERFORM t.is(public.clear_outreach(ARRAY['x@y.example'])->>'paused', 'Not started yet', 'paused until a person starts it');
  PERFORM public.support_set_outreach(true, 5, 'Checks passed');

  -- Who may be written to: not people who stopped, bounced or reported spam anywhere, and only so many a day.
  INSERT INTO public.email_suppressions VALUES ('spam@y.example', 'complained'); INSERT INTO public.email_opt_outs VALUES (org, 'left@y.example');
  PERFORM public.record_outreach_stop(' Stop@Y.example ', 'unsubscribed');
  r := public.clear_outreach(ARRAY['A1@y.example', 'a1@y.example', 'spam@y.example', 'LEFT@y.example', 'stop@y.example', 'nonsense', 'a2@y.example', 'a3@y.example', 'a4@y.example', 'a5@y.example', 'a6@y.example']);
  PERFORM t.is(jsonb_array_length(r->'send'), 5, 'five a day'); PERFORM t.is(r->'send' ? 'a6@y.example', false, 'the sixth waits');
  PERFORM t.is((SELECT string_agg(x->>'email' || ' ' || (x->>'why'), ', ') FROM jsonb_array_elements(r->'skip') AS x),
    'spam@y.example do not contact, left@y.example do not contact, stop@y.example do not contact, nonsense not an email address, a6@y.example over today''s limit', 'why each one is left out');
  PERFORM t.is(jsonb_array_length(public.clear_outreach(ARRAY['a7@y.example'])->'send'), 0, 'the day is full');
  UPDATE public.outreach_sends SET cleared_at = now() - interval '2 days';
  PERFORM t.is(public.clear_outreach(ARRAY['a1@y.example'])->'skip'->0->>'why', 'had an email in the last 3 days', 'not too soon');
  UPDATE public.outreach_sends SET cleared_at = now() - interval '20 days';
  PERFORM t.is(jsonb_array_length(public.clear_outreach(ARRAY['a1@y.example'])->'send'), 1, 'a second one later');
  UPDATE public.outreach_sends SET cleared_at = now() - interval '20 days';
  PERFORM t.is(public.clear_outreach(ARRAY['a1@y.example'])->'skip'->0->>'why', 'already had two emails', 'two are the most');

  -- One spam report pauses outreach. The person who reported is also a student of this institute.
  PERFORM t.is(public.record_outreach_stop('a2@y.example', 'bounced'), false, 'a bounce does not pause it');
  PERFORM t.is(public.record_outreach_stop('P1@lanes.example', 'complained'), true, 'one spam report does');
  r := public.clear_outreach(ARRAY['new@y.example']);
  PERFORM t.is(r->>'paused', 'Someone reported an outreach email as spam', 'says why'); PERFORM t.is(jsonb_array_length(r->'send'), 0, 'nobody is cleared');
  PERFORM t.is(public.record_outreach_stop('', 'complained'), true, 'a report without an address counts');
  PERFORM t.fails('SELECT public.record_outreach_stop('''', ''unsubscribed'')', 'PT400'); PERFORM t.fails('SELECT public.record_outreach_stop(''a@y.example'', ''bored'')', 'PT400');

  -- Certificates still go out to everyone, that person included.
  PERFORM t.login(a);
  PERFORM t.is((public.queue_certificate_emails(batch)->>'queued')::int, 6, 'outreach is paused, all six are queued');
  mail := public.claim_certificate_emails();
  PERFORM t.is(jsonb_array_length(mail->'emails'), 6, 'and all six leave');
  PERFORM public.finish_certificate_emails((mail->>'group_id')::uuid, (SELECT jsonb_agg(jsonb_build_object('id', e->>'id', 'provider_id', 'p')) FROM jsonb_array_elements(mail->'emails') AS e));
  PERFORM t.is((SELECT count(*)::int FROM public.email_suppressions WHERE email = 'p1@lanes.example'), 0, 'an outreach report does not block certificates');
  PERFORM t.is((SELECT count(*)::int FROM public.email_suspensions), 0, 'nor pause the institute');

  -- A stop holds for the next batch and the one after, and reaches outreach too.
  SELECT id INTO one FROM public.certificate_emails WHERE email = 'p2@lanes.example';
  PERFORM public.stop_certificate_emails(one);
  SELECT id INTO one FROM public.certificate_emails WHERE email = 'p3@lanes.example';
  PERFORM public.record_email_event(one, 'p', 'bounced', 'No such user', true, 'p3@lanes.example');
  later := t.issue(org, 6, NULL, gen_random_uuid(), 'P%s@Lanes.example'); third := t.issue(org, 6, NULL, gen_random_uuid(), 'p%s@lanes.example');
  PERFORM t.is((public.queue_certificate_emails(later)->>'suppressed')::int, 2, 'next batch'); PERFORM t.is((public.queue_certificate_emails(third)->>'suppressed')::int, 2, 'the batch after that');
  PERFORM t.login(helper); PERFORM public.support_set_outreach(true, 50, 'Looked into the report');
  PERFORM t.is((SELECT count(*)::int FROM jsonb_array_elements(public.clear_outreach(ARRAY['p2@lanes.example', 'p3@lanes.example'])->'skip') AS x WHERE x->>'why' = 'do not contact'), 2, 'outreach leaves them alone');
  PERFORM t.is((public.support_outreach()->>'stops')::int, 3, 'three stops'); PERFORM t.is(public.support_outreach()->>'paused_at', NULL, 'running again');
  PERFORM t.fails('SELECT public.support_set_outreach(true, 51, ''More please'')', 'PT400');
  PERFORM t.is((SELECT count(*)::int FROM public.support_actions WHERE action = 'set_outreach'), 2, 'who started it is kept');

  -- A copy that bounces blocks the office, not the student.
  PERFORM t.login(a);
  PERFORM public.queue_certificate_emails(NULL, (SELECT id FROM public.certificates WHERE batch_id = batch AND recipient_name = 'Person 4'), _cc => 'Office@lanes.example');
  SELECT id INTO one FROM public.certificate_emails WHERE cc IS NOT NULL;
  PERFORM public.record_email_event(one, 'p', 'delivered', NULL, false, 'p4@lanes.example');
  PERFORM public.record_email_event(one, 'p', 'bounced', 'Mailbox gone', true, 'office@lanes.example');
  PERFORM t.is((SELECT status FROM public.certificate_emails WHERE id = one), 'delivered', 'the student''s email arrived');
  PERFORM t.is((SELECT string_agg(email, ',' ORDER BY email) FROM public.email_suppressions), 'office@lanes.example,p3@lanes.example,spam@y.example', 'only the office is blocked');

  -- No certificate function knows that outreach exists.
  PERFORM t.is((SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc AS p WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc ~* 'outreach'),
    'clear_outreach,record_outreach_stop,support_outreach,support_set_outreach', 'kept apart');
  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM t.fails('SELECT * FROM public.outreach_stops', '42501');
  EXECUTE 'RESET ROLE';
END $$;
ROLLBACK;
