BEGIN;
-- W4 Scheduling, copies, opting out, reminders and pausing a bad sender.
DO $$
DECLARE a uuid := t.person('d@delivery.in'); org uuid; batch uuid; later uuid; cert public.certificates; mail jsonb; result jsonb; n integer;
BEGIN
  org := t.org(a, 'Delivery Institute'); PERFORM t.login(a);
  batch := t.issue(org, 4, NULL, gen_random_uuid(), 'r%s@example.com');
  INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'growth');

  -- Scheduled emails wait, can be called back, and are checked again before they go.
  PERFORM t.fails(format('SELECT public.queue_certificate_emails(%L, _send_at => now() + interval ''61 days'')', batch), 'PT400');
  PERFORM t.fails(format('SELECT public.queue_certificate_emails(%L, _cc => ''x@example.com'')', batch), 'PT400');
  PERFORM public.queue_certificate_emails(batch, _send_at => now() + interval '1 day');
  PERFORM t.is(public.claim_certificate_emails(), NULL::jsonb, 'nothing leaves early');
  PERFORM t.is((public.get_batch_email_report(batch)->>'scheduled')::int, 4, 'four are waiting');
  PERFORM t.is(public.cancel_scheduled_emails(batch), 4, 'called back');
  PERFORM public.queue_certificate_emails(batch, _send_at => now() + interval '1 day');
  SELECT * INTO cert FROM public.certificates WHERE batch_id = batch AND recipient_name = 'Person 1';
  PERFORM public.manage_certificate_lifecycle(cert.id, 'revoke', 'Mistake', gen_random_uuid());
  SELECT * INTO cert FROM public.certificates WHERE batch_id = batch AND recipient_name = 'Person 2';
  PERFORM t.is((public.get_email_choice(cert.recipient_token)->>'stopped')::boolean, false, 'not stopped yet');
  PERFORM t.is(public.stop_certificate_emails(cert.recipient_token), true, 'stopped');
  PERFORM t.is(public.stop_certificate_emails(gen_random_uuid()), false, 'an unknown link stops nothing');
  UPDATE public.certificate_emails SET send_after = now() - interval '1 minute';
  mail := public.claim_certificate_emails();
  PERFORM t.is(jsonb_array_length(mail->'emails'), 2, 'not the revoked one, not the one who stopped');
  PERFORM public.finish_certificate_emails((mail->>'group_id')::uuid, (SELECT jsonb_agg(jsonb_build_object('id', e->>'id', 'provider_id', 'p')) FROM jsonb_array_elements(mail->'emails') AS e));

  -- Stopping lasts for the next batch too, but only for this organisation.
  later := t.issue(org, 2, NULL, gen_random_uuid(), 'r%s@example.com');
  result := public.queue_certificate_emails(later);
  PERFORM t.is((result->>'suppressed')::int, 1, 'Person 2 stopped these emails'); PERFORM t.is((result->>'queued')::int, 1, 'Person 1 did not');
  DELETE FROM public.certificate_emails WHERE batch_id = later;

  -- One certificate can have a copy.
  SELECT * INTO cert FROM public.certificates WHERE batch_id = later AND recipient_name = 'Person 1';
  PERFORM public.queue_certificate_emails(NULL, cert.id, NULL, NULL, NULL, 'office@example.com');
  mail := public.claim_certificate_emails();
  PERFORM t.is(mail->'emails'->0->>'cc', 'office@example.com', 'the copy'); PERFORM t.is(mail->'emails'->0->>'kind', 'certificate', 'the kind');
  UPDATE public.certificate_emails SET status = 'delivered' WHERE batch_id = later;

  -- Reminders: off by the switch, off by default, then two at most, three days apart, one to each person.
  PERFORM public.save_email_settings(org, '{"remind_unopened":true,"nudge_share":true}');
  UPDATE public.certificate_emails SET created_at = now() - interval '4 days';
  PERFORM t.is(public.queue_recipient_reminders(), 0, 'the switch is off');
  UPDATE public.feature_switches SET enabled = true;
  PERFORM t.is(public.queue_recipient_reminders(), 3, 'persons 1, 3 and 4 have not opened');
  PERFORM t.is(public.queue_recipient_reminders(), 0, 'running again adds nothing');
  UPDATE public.certificate_emails SET created_at = now() - interval '4 days', status = 'delivered' WHERE kind = 'unopened';
  SELECT * INTO cert FROM public.certificates WHERE batch_id = batch AND recipient_name = 'Person 3';
  PERFORM public.log_recipient_event(cert.recipient_token, 'certificate_view'); PERFORM public.log_recipient_event(cert.recipient_token, 'certificate_download');
  PERFORM t.is(public.queue_recipient_reminders(), 2, 'person 3 opened it');
  UPDATE public.certificate_emails SET created_at = created_at - interval '4 days', status = 'delivered' WHERE status IN ('queued', 'delivered', 'sent');
  PERFORM t.is(public.queue_recipient_reminders(), 0, 'two reminders are the most');
  UPDATE public.certificate_verifications SET verified_at = now() - interval '2 days' WHERE certificate_id = cert.id;
  PERFORM t.is(public.queue_recipient_reminders(), 1, 'one nudge to share');
  PERFORM t.is((SELECT kind FROM public.certificate_emails WHERE certificate_id = cert.id ORDER BY created_at DESC LIMIT 1), 'share', 'its kind');
  UPDATE public.certificate_emails SET created_at = created_at - interval '9 days', status = 'delivered' WHERE kind = 'share';
  PERFORM t.is(public.queue_recipient_reminders(), 0, 'once only');

  -- The report for a batch counts each person once.
  PERFORM t.is((public.get_batch_email_report(batch)->>'opened')::int, 1, 'one opened');
  PERFORM public.record_email_activity((SELECT e.id FROM public.certificate_emails AS e JOIN public.certificates AS c ON c.id = e.certificate_id
    WHERE c.batch_id = batch AND c.recipient_name = 'Person 4' AND e.kind = 'certificate' AND e.status = 'delivered'), 'clicked');
  PERFORM t.is((public.get_batch_email_report(batch)->>'clicked')::int, 2, 'two clicked');

  -- Automatic emails need Growth. The database says so, not the page.
  UPDATE public.account_plans SET plan = 'starter' WHERE account_id = a;
  PERFORM t.fails(format('SELECT public.save_email_settings(%L, ''{"nudge_share":true}'')', org), 'PT403');
  PERFORM t.fails(format('SELECT public.require_email_sender(%L)', org), 'PT403');
  UPDATE public.account_plans SET plan = 'growth' WHERE account_id = a;
  PERFORM public.require_email_sender(org);
  PERFORM t.fails(format('SELECT public.require_email_sender(%L, true)', org), 'PT403');

  -- The issuer's own address is used only once it is verified.
  PERFORM public.save_email_sender(org, 'Mail.Delivery.in', 'Office', 'd1', 'pending', '[]');
  DELETE FROM public.certificate_emails;
  SELECT * INTO cert FROM public.certificates WHERE batch_id = batch AND recipient_name = 'Person 4';
  PERFORM public.queue_certificate_emails(NULL, cert.id); mail := public.claim_certificate_emails();
  PERFORM t.is(mail->'emails'->0->>'sender', NULL::text, 'not verified');
  PERFORM public.save_email_sender(org, 'mail.delivery.in', 'office', 'd1', 'verified', '[]');
  UPDATE public.certificate_emails SET status = 'sent'; PERFORM public.queue_certificate_emails(NULL, cert.id); mail := public.claim_certificate_emails();
  PERFORM t.is(mail->'emails'->0->>'sender', 'office@mail.delivery.in', 'verified');

  -- Three spam reports pause the organisation and tell its owner. Support can start it again.
  FOR n IN 1..3 LOOP
    INSERT INTO public.certificate_emails (certificate_id, organization_id, batch_id, email, status) VALUES (cert.id, org, batch, 'x@example.com', 'delivered');
  END LOOP;
  UPDATE public.certificate_emails SET status = 'complained' WHERE email = 'x@example.com';
  PERFORM t.fails(format('SELECT public.queue_certificate_emails(%L)', batch), 'PT409');
  PERFORM t.is((SELECT count(*)::int FROM public.issuer_emails WHERE kind = 'email_suspended' AND email = 'd@delivery.in'), 1, 'the owner is told once');
  mail := public.claim_issuer_emails(); PERFORM t.is(mail->'emails'->0->>'kind', 'email_suspended', 'issuer queue');
  PERFORM t.is(public.claim_issuer_emails(), NULL::jsonb, 'claimed once');
  PERFORM public.release_issuer_emails((mail->>'group_id')::uuid); mail := public.claim_issuer_emails();
  PERFORM public.finish_issuer_emails((mail->>'group_id')::uuid, jsonb_build_array(jsonb_build_object('id', mail->'emails'->0->>'id', 'provider_id', 'p')));
  PERFORM t.is((SELECT status FROM public.issuer_emails), 'sent', 'sent');
  PERFORM public.record_email_event((mail->'emails'->0->>'id')::uuid, 'p', 'delivered', NULL, false);
  PERFORM public.record_email_event((mail->'emails'->0->>'id')::uuid, 'p', 'sent', NULL, false);
  PERFORM t.is((SELECT status FROM public.issuer_emails), 'delivered', 'events for issuer emails, and a late one changes nothing');
  PERFORM t.is(public.record_email_event(gen_random_uuid(), 'p', 'delivered', NULL, false), false, 'an unknown email');
  PERFORM t.fails(format('SELECT public.support_resume_email(%L, ''Checked the list'')', org), '42501');
  INSERT INTO public.support_staff (user_id) VALUES (a);
  PERFORM public.support_resume_email(org, 'Checked the list');
  PERFORM t.is(public.get_email_settings(org)->>'suspended', NULL::text, 'running again');
END $$;

-- Strangers and the public API get nothing.
DO $$
DECLARE owner uuid := t.person('o@private.in'); stranger uuid := t.person('s@elsewhere.in'); org uuid := t.org(owner, 'Private Institute'); batch uuid;
BEGIN
  PERFORM t.login(owner); batch := t.issue(org, 1);
  PERFORM t.login(stranger);
  PERFORM t.is(public.get_batch_email_report(batch), NULL::jsonb, 'no report'); PERFORM t.is(public.get_email_settings(org), NULL::jsonb, 'no settings');
  PERFORM t.fails(format('SELECT public.cancel_scheduled_emails(%L)', batch), '42501');
  PERFORM t.fails(format('SELECT public.save_email_settings(%L, ''{}'')', org), '42501');
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM t.fails('SELECT public.claim_issuer_emails()', '42501'); PERFORM t.fails('SELECT public.queue_recipient_reminders()', '42501');
  PERFORM t.fails('SELECT * FROM public.issuer_emails', '42501'); PERFORM t.fails('UPDATE public.feature_switches SET enabled = true', '42501');
  PERFORM t.fails('SELECT public.support_set_feature(''scan_offers'', true, ''Mine now'')', '42501');
  EXECUTE 'RESET ROLE';
END $$;
ROLLBACK;
