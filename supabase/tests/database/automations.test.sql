BEGIN;
-- D5 Automatic emails: limits, stopping for good, and a chosen time.
CREATE FUNCTION pg_temp.go(_days integer) RETURNS integer LANGUAGE plpgsql AS $$ -- time passes, the work runs, and everything due leaves
DECLARE mail jsonb; n integer;
BEGIN
  UPDATE public.certificate_emails SET created_at = created_at - make_interval(days => _days), first_tried_at = first_tried_at - make_interval(days => _days), send_after = send_after - make_interval(days => _days);
  UPDATE public.certificate_verifications SET verified_at = verified_at - make_interval(days => _days);
  PERFORM public.queue_recipient_reminders(); mail := public.claim_certificate_emails(); n := coalesce(jsonb_array_length(mail->'emails'), 0);
  IF n > 0 THEN PERFORM public.finish_certificate_emails((mail->>'group_id')::uuid, (SELECT jsonb_agg(jsonb_build_object('id', e->>'id', 'provider_id', 'p')) FROM jsonb_array_elements(mail->'emails') AS e)); END IF;
  RETURN n;
END $$;
DO $$
DECLARE a uuid := t.person('a@auto.in'); org uuid; batch uuid; two uuid; c public.certificates; d integer; total integer := 0; r jsonb; link uuid; n integer;
BEGIN
  org := t.org(a, 'Auto Institute'); PERFORM t.login(a); INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'starter'); INSERT INTO public.certificate_credit_accounts VALUES (a, 500);
  UPDATE public.feature_switches SET enabled = true WHERE name = 'email_automations';
  batch := t.issue(org, 5, NULL, gen_random_uuid(), 'p%s@auto.example');

  -- Basic delivery on every plan. A chosen time and automatic emails from Growth.
  PERFORM t.fails(format('SELECT public.queue_certificate_emails(%L, _send_at => now() + interval ''1 day'')', batch), 'PT403');
  PERFORM t.fails(format('SELECT public.save_email_settings(%L, ''{"remind_unopened":true}'')', org), 'PT403'); PERFORM t.fails(format('SELECT public.save_email_settings(%L, ''{"office_email":"o@auto.in"}'')', org), 'PT403');
  PERFORM public.save_email_settings(org, '{"notify_leads":false,"office_email":""}');
  PERFORM t.is((public.queue_certificate_emails(batch, _send_at => now())->>'queued')::int, 5, 'Starter sends now'); DELETE FROM public.certificate_emails;
  UPDATE public.account_plans SET plan = 'growth' WHERE account_id = a;

  -- Ceremony day, in ten days.
  PERFORM public.save_email_settings(org, '{"remind_unopened":true,"nudge_share":true}');
  PERFORM public.queue_certificate_emails(batch, _send_at => now() + interval '10 days');
  PERFORM t.is(pg_temp.go(9), 0, 'not a day early'); PERFORM t.is(pg_temp.go(1), 5, 'on the day');
  -- The three days count from the day it left, not the day it was scheduled.
  PERFORM t.is(pg_temp.go(1), 0, 'the day after'); PERFORM t.is(pg_temp.go(1), 0, 'two days after'); PERFORM t.is(pg_temp.go(2), 5, 'then the first reminder');
  -- 60 more days, the work running every day: one more, and then never again.
  FOR d IN 1..50 LOOP n := pg_temp.go(1); total := total + n; PERFORM t.is(n = 0 OR d >= 3, true, 'at least three days apart, day ' || d); END LOOP;
  PERFORM t.is(total, 5, 'one more each'); PERFORM t.is((SELECT max(k)::int FROM (SELECT count(*) AS k FROM public.certificate_emails WHERE kind = 'unopened' GROUP BY certificate_id) AS x), 2, 'two at most');

  -- Opened while the reminder waits: it does not leave.
  two := t.issue(org, 5, NULL, gen_random_uuid(), 'q%s@auto.example'); PERFORM public.queue_certificate_emails(two); PERFORM t.is(pg_temp.go(0), 5, 'the second batch');
  UPDATE public.certificate_emails SET created_at = created_at - interval '4 days', first_tried_at = first_tried_at - interval '4 days' WHERE batch_id = two; PERFORM t.is(public.queue_recipient_reminders(), 5, 'five reminders wait');
  SELECT * INTO c FROM public.certificates WHERE batch_id = two AND recipient_name = 'Person 1'; PERFORM public.log_recipient_event(c.recipient_token, 'certificate_view'); PERFORM public.log_recipient_event(c.recipient_token, 'certificate_download');
  SELECT e.id INTO link FROM public.certificate_emails AS e WHERE e.email = 'q2@auto.example' AND e.kind = 'certificate'; PERFORM public.stop_certificate_emails(link);
  SELECT e.id INTO link FROM public.certificate_emails AS e WHERE e.email = 'q3@auto.example' AND e.kind = 'certificate'; PERFORM public.record_email_event(link, 'p', 'bounced', 'No such user', true);
  PERFORM t.is(pg_temp.go(0), 2, 'not the one who opened it, not the one who stopped, not the one that bounced');
  -- Share: once, a day after the download, and not once they have shared.
  PERFORM t.is(pg_temp.go(1), 0, 'not within a day of it'); PERFORM t.is(pg_temp.go(1), 1, 'one nudge');
  PERFORM t.is((SELECT count(*)::int FROM public.certificate_emails WHERE certificate_id = c.id AND kind = 'share'), 1, 'it is the nudge'); total := 0;
  FOR d IN 1..40 LOOP PERFORM pg_temp.go(1); END LOOP; PERFORM t.is((SELECT count(*)::int FROM public.certificate_emails WHERE kind = 'share'), 1, 'never a second');
  PERFORM t.is((SELECT count(*)::int FROM public.certificate_emails WHERE lower(email) IN ('q2@auto.example', 'q3@auto.example') AND status NOT IN ('suppressed', 'bounced') AND kind <> 'certificate'), 0, 'nothing more to the two who are out');

  -- Stopping is for good: a new batch, a correction back to that address and turning automatic emails off and on change nothing, and no function undoes it.
  PERFORM public.save_email_settings(org, '{"remind_unopened":false,"nudge_share":false}'); PERFORM public.save_email_settings(org, '{"remind_unopened":true,"nudge_share":true}');
  two := t.issue(org, 5, NULL, gen_random_uuid(), 'Q%s@Auto.example'); r := public.queue_certificate_emails(two); PERFORM t.is((r->>'suppressed')::int, 2, 'still out'); PERFORM t.is(pg_temp.go(0), 3, 'three leave');
  PERFORM t.is((public.queue_certificate_emails(NULL, c.id, 'q2@auto.example')->>'suppressed')::int, 1, 'nor by typing the address again');
  PERFORM t.is((SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosrc ~* 'DELETE FROM public\.(email_opt_outs|email_suppressions)'), 0, 'no way back');

  -- Turned off while reminders wait: they do not leave.
  UPDATE public.certificate_emails SET created_at = created_at - interval '4 days', first_tried_at = first_tried_at - interval '4 days' WHERE batch_id = two; PERFORM public.queue_recipient_reminders();
  PERFORM public.save_email_settings(org, '{"remind_unopened":false}'); PERFORM t.is(public.claim_certificate_emails(), NULL::jsonb, 'off means off'); PERFORM public.save_email_settings(org, '{"remind_unopened":true}');

  -- The office: one email for a batch, after all of it has left, with no names.
  PERFORM t.fails(format('SELECT public.save_email_settings(%L, ''{"office_email":"nonsense"}'')', org), 'PT400'); UPDATE public.certificate_emails SET first_tried_at = first_tried_at - interval '9 days';
  PERFORM public.save_email_settings(org, '{"office_email":" Office@Auto.in "}'); PERFORM t.is(public.get_email_settings(org)->>'office_email', 'office@auto.in', 'saved');
  two := t.issue(org, 3, NULL, gen_random_uuid(), 'z%s@auto.example'); SELECT * INTO c FROM public.certificates WHERE batch_id = two LIMIT 1;
  PERFORM public.queue_certificate_emails(NULL, c.id); PERFORM pg_temp.go(0); PERFORM t.is(public.queue_batch_copies(), 0, 'one certificate is not the batch');
  PERFORM public.queue_certificate_emails(two); PERFORM t.is(public.queue_batch_copies(), 0, 'not while some wait'); PERFORM pg_temp.go(0);
  PERFORM t.is(public.queue_batch_copies(), 1, 'one email'); PERFORM t.is(public.queue_batch_copies(), 0, 'one only');
  SELECT to_jsonb(i) INTO r FROM public.issuer_emails AS i WHERE kind = 'batch_copy'; PERFORM t.is(r->>'email', 'office@auto.in', 'to the office'); PERFORM t.is((r->'data'->>'sent')::int, 3, 'three sent'); PERFORM t.is(r::text ~ 'Person|auto\.example', false, 'no names or addresses');
  PERFORM t.is(public.get_email_choice((r->>'id')::uuid)->>'org_name', 'Auto Institute', 'its stop link works'); PERFORM public.stop_certificate_emails((r->>'id')::uuid);
  two := t.issue(org, 2, NULL, gen_random_uuid(), 'y%s@auto.example'); PERFORM public.queue_certificate_emails(two); PERFORM pg_temp.go(0); PERFORM t.is(public.queue_batch_copies(), 0, 'the office stopped it'); PERFORM t.fails(format('SELECT public.save_email_settings(%L, ''{"office_email":"office@auto.in"}'')', org), 'PT409');

  -- A plan that ended does not trap old choices.
  UPDATE public.account_plans SET plan = 'starter' WHERE account_id = a; PERFORM public.save_email_settings(org, '{"remind_unopened":false}'); PERFORM t.fails(format('SELECT public.save_email_settings(%L, ''{"remind_unopened":true}'')', org), 'PT403');
  PERFORM t.is((public.get_email_settings(org)->>'nudge_share')::boolean, true, 'the other choice is left as it was'); PERFORM t.is(public.queue_recipient_reminders(), 0, 'and sends nothing');
END $$;
ROLLBACK;
