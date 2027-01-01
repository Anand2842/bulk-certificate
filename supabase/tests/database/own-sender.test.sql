BEGIN;
-- D4 An institute's own sending address: Growth and above, and never before it is verified.
DO $$
DECLARE a uuid := t.person('s@sender.in'); b uuid := t.person('other@sender.in'); org uuid; other uuid; batch uuid; mail jsonb; n integer; was timestamptz;
BEGIN
  org := t.org(a, 'Sender Institute'); other := t.org(b, 'Other'); PERFORM t.login(a); batch := t.issue(org, 1, NULL, gen_random_uuid(), 'p%s@sender.example');
  PERFORM t.fails(format('SELECT public.require_email_sender(%L)', org), 'PT403'); -- the switch is off
  UPDATE public.feature_switches SET enabled = true WHERE name IN ('email_senders', 'email_automations');
  PERFORM t.fails(format('SELECT public.require_email_sender(%L)', org), 'PT403');
  INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'starter'); PERFORM t.fails(format('SELECT public.require_email_sender(%L)', org), 'PT403');
  UPDATE public.account_plans SET plan = 'growth' WHERE account_id = a; PERFORM public.require_email_sender(org);
  PERFORM t.fails(format('SELECT public.require_email_sender(%L)', other), '42501');
  PERFORM public.save_email_sender(org, 'mail.sender.in', 'office', 'd1', 'pending', '[{"type":"TXT","name":"x","value":"y"}]');
  PERFORM t.fails(format('SELECT public.save_email_sender(%L, ''mail.sender.in'', ''x'', ''d1'', ''verified'', ''[]'')', other), 'PT409');

  -- Waiting, wrong, working, stopped: only one of them is sent from.
  FOREACH n IN ARRAY ARRAY[1, 2, 3, 4, 5] LOOP
    PERFORM public.update_email_sender('mail.sender.in', (ARRAY['pending', 'failed', 'verified', 'failed', 'pending'])[n]);
    DELETE FROM public.certificate_emails; PERFORM public.queue_certificate_emails(batch); mail := public.claim_certificate_emails();
    PERFORM t.is(mail->'emails'->0->>'sender', CASE WHEN n = 3 THEN 'office@mail.sender.in' END, 'state ' || n);
  END LOOP;
  PERFORM t.is((SELECT string_agg(kind || ' ' || (data->>'address'), ',') FROM public.issuer_emails), 'sender_stopped office@mail.sender.in', 'the owner is told once, when it stops');
  PERFORM t.is(public.get_email_settings(org)->'sender'->>'stopped_at' IS NOT NULL, true, 'and the screen says so'); PERFORM t.is(jsonb_array_length(public.get_email_settings(org)->'sender'->'records'), 1, 'with the records still there');
  PERFORM public.update_email_sender('mail.sender.in', 'verified', '[]'); PERFORM t.is(public.get_email_settings(org)->'sender'->>'stopped_at', NULL, 'fixed');
  DELETE FROM public.certificate_emails; PERFORM public.queue_certificate_emails(batch); UPDATE public.account_plans SET plan = 'starter' WHERE account_id = a;
  PERFORM t.is(public.claim_certificate_emails()->'emails'->0->>'sender', NULL, 'a lower plan goes back to our address'); UPDATE public.account_plans SET plan = 'growth' WHERE account_id = a;
  UPDATE public.feature_switches SET enabled = false WHERE name = 'email_senders'; DELETE FROM public.certificate_emails; PERFORM public.queue_certificate_emails(batch);
  PERFORM t.is(public.claim_certificate_emails()->'emails'->0->>'sender', NULL, 'and so does the switch'); UPDATE public.feature_switches SET enabled = true WHERE name = 'email_senders';

  -- Looked at again without anyone pressing a button.
  PERFORM t.is((SELECT count(*)::int FROM public.claim_email_senders()), 0, 'just checked'); UPDATE public.email_senders SET checked_at = now() - interval '1 hour';
  PERFORM t.is((SELECT count(*)::int FROM public.claim_email_senders()), 0, 'a working one waits a day'); UPDATE public.email_senders SET checked_at = now() - interval '25 hours';
  PERFORM t.is((SELECT count(*)::int FROM public.claim_email_senders()), 1, 'then it is due'); PERFORM t.is((SELECT count(*)::int FROM public.claim_email_senders()), 0, 'once');
  PERFORM public.save_email_sender(org, 'post.sender.in', 'office', 'd2', 'pending', '[]'); PERFORM t.is((SELECT stopped_at FROM public.email_senders), NULL::timestamptz, 'a new address has not stopped');
  UPDATE public.email_senders SET checked_at = now() - interval '31 minutes'; PERFORM t.is((SELECT count(*)::int FROM public.claim_email_senders()), 1, 'a waiting one every half hour');
  UPDATE public.email_senders SET checked_at = now() - interval '1 hour', created_at = now() - interval '31 days'; PERFORM t.is((SELECT count(*)::int FROM public.claim_email_senders()), 0, 'for 30 days');
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM t.fails('SELECT public.update_email_sender(''post.sender.in'', ''verified'')', '42501'); PERFORM t.fails('SELECT * FROM public.claim_email_senders()', '42501'); PERFORM t.fails('UPDATE public.email_senders SET status = ''verified''', '42501');
  EXECUTE 'RESET ROLE';
END $$;
ROLLBACK;
