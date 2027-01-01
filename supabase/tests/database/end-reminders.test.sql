BEGIN;
-- D6 Reminders before an end date: each step once, none for a revoked certificate, and extending keeps the code.
DO $$
DECLARE a uuid := t.person('a@steps.in'); org uuid; batch uuid; c public.certificates; gone public.certificates; before jsonb; d integer; m jsonb; steps text;
BEGIN
  org := t.org(a, 'Steps Institute'); PERFORM t.login(a); INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'growth'); UPDATE public.feature_switches SET enabled = true WHERE name = 'end_date_reminders';
  batch := t.issue(org, 2, NULL, gen_random_uuid(), 'p%s@steps.example'); PERFORM public.save_email_settings(org, '{"remind_ending":true}');
  UPDATE public.certificates SET valid_until = now() + interval '40 days' WHERE batch_id = batch;
  SELECT * INTO c FROM public.certificates WHERE batch_id = batch AND recipient_name = 'Person 1'; SELECT * INTO gone FROM public.certificates WHERE batch_id = batch AND recipient_name = 'Person 2';
  PERFORM public.manage_certificate_lifecycle(gone.id, 'revoke', 'Issued by mistake', gen_random_uuid());

  -- 45 days, the work running several times a day. The clock is moved by moving the dates.
  FOR d IN 1..45 LOOP
    UPDATE public.certificates SET valid_until = valid_until - interval '1 day' WHERE batch_id = batch; UPDATE public.ending_notices SET valid_until = valid_until - interval '1 day';
    PERFORM public.run_end_dates(); PERFORM public.run_end_dates(); PERFORM public.run_end_dates();
    m := public.claim_certificate_emails(); UPDATE public.certificate_emails SET status = 'delivered', lease_until = NULL WHERE status = 'sending';
  END LOOP;
  SELECT string_agg(days::text, ',' ORDER BY days DESC) INTO steps FROM public.ending_notices WHERE certificate_id = c.id; PERFORM t.is(steps, '30,7,1,0', 'each step once');
  PERFORM t.is((SELECT string_agg(days_left::text, ',' ORDER BY days_left DESC) FROM public.certificate_emails WHERE certificate_id = c.id AND kind = 'ending'), '30,7', 'the recipient hears twice');
  PERFORM t.is((SELECT count(*)::int FROM public.ending_notices WHERE certificate_id = gone.id) + (SELECT count(*)::int FROM public.certificate_emails WHERE certificate_id = gone.id), 0, 'nothing for the revoked one');

  -- Ended: the record is there, and the page can ask for a renewal.
  PERFORM t.is((SELECT status FROM public.get_certificate_verification_page(c.serial_number)), 'ended', 'ended, not gone'); PERFORM t.is(public.can_request_renewal(c.id), true, 'renewal'); PERFORM t.is(public.can_request_renewal(gone.id), false, 'not for the revoked one');
  before := jsonb_build_object('code', c.serial_number, 'qr', c.verification_token, 'link', c.recipient_token);
  PERFORM t.is(public.extend_certificates(org, now() + interval '20 days', 'Renewed', ARRAY[c.id]), 1, 'extended');
  PERFORM t.is((SELECT jsonb_build_object('code', serial_number, 'qr', verification_token, 'link', recipient_token) FROM public.certificates WHERE id = c.id), before, 'same code, QR and link');
  PERFORM t.is((SELECT status FROM public.get_certificate_verification_page(c.serial_number)), 'active', 'valid again'); PERFORM t.is(public.can_request_renewal(c.id), false, 'nothing to renew');
  PERFORM t.is((SELECT count(*)::int FROM public.certificate_credit_orders), 0, 'free');

  -- Extended or revoked while the reminder waits: it does not leave with the old news.
  PERFORM public.run_end_dates(); PERFORM t.is((SELECT count(*)::int FROM public.certificate_emails WHERE status = 'queued' AND kind = 'ending'), 1, 'the 30-day one for the new date');
  UPDATE public.certificate_emails SET created_at = created_at - interval '1 minute' WHERE status = 'queued';
  PERFORM public.extend_certificates(org, now() + interval '25 days', 'A little longer', ARRAY[c.id]); PERFORM public.run_end_dates(); m := public.claim_certificate_emails();
  PERFORM t.is(jsonb_array_length(m->'emails'), 1, 'one email, about the newest date'); UPDATE public.certificate_emails SET status = 'delivered' WHERE status = 'sending';
  UPDATE public.certificates SET valid_until = now() + interval '5 days' WHERE id = c.id; PERFORM public.run_end_dates(); PERFORM public.manage_certificate_lifecycle(c.id, 'revoke', 'Withdrawn', gen_random_uuid());
  PERFORM t.is(public.claim_certificate_emails(), NULL::jsonb, 'revoked meanwhile');
END $$;
ROLLBACK;
