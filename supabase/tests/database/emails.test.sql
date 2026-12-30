BEGIN;
DO $$
DECLARE a uuid := t.person('m@mailer.in'); org uuid; batch uuid; r jsonb; g jsonb; g2 jsonb; e jsonb; one uuid; cert uuid; total int := 0;
BEGIN
  org := t.org(a, 'Mail Institute'); PERFORM t.login(a);
  INSERT INTO public.certificate_credit_accounts VALUES (a, 1000);
  batch := t.issue(org, 504, NULL, gen_random_uuid(), 'person%s@site.in');
  UPDATE public.certificates SET recipient_email = NULL WHERE batch_id = batch AND recipient_name = 'Person 1';
  UPDATE public.certificates SET recipient_email = 'not an address' WHERE batch_id = batch AND recipient_name = 'Person 2';
  UPDATE public.certificates SET recipient_name = 'Win at www.spam.in' WHERE batch_id = batch AND recipient_name = 'Person 3';
  INSERT INTO public.email_suppressions VALUES ('person4@site.in', 'bounced');
  r := public.queue_certificate_emails(batch);
  PERFORM t.is(r, '{"queued":500,"already":0,"missing":1,"invalid":2,"suppressed":1,"inactive":0}'::jsonb, '500 queued');
  PERFORM t.is((public.queue_certificate_emails(batch)->>'queued')::int, 0, 'pressing send twice queues nothing more');

  -- A sender that stops halfway: the same group comes back under the same ID.
  g := public.claim_certificate_emails();
  PERFORM t.is(jsonb_array_length(g->'emails'), 100, 'groups of 100');
  UPDATE public.certificate_emails SET lease_until = now() - interval '1 second' WHERE group_id = (g->>'group_id')::uuid;
  g2 := public.claim_certificate_emails();
  PERFORM t.is(g2, g, 'an interrupted group is repeated exactly');
  LOOP
    EXIT WHEN g2 IS NULL;
    total := total + jsonb_array_length(g2->'emails');
    PERFORM public.finish_certificate_emails((g2->>'group_id')::uuid, (SELECT jsonb_agg(jsonb_build_object('id', x->>'id', 'provider_id', 'p' || (x->>'id'))) FROM jsonb_array_elements(g2->'emails') AS x));
    g2 := public.claim_certificate_emails();
  END LOOP;
  PERFORM t.is(total, 500, 'every email sent once');

  -- Events in any order.
  one := (g->'emails'->0->>'id')::uuid;
  PERFORM public.record_email_event(one, 'x', 'delivered', NULL, false);
  PERFORM public.record_email_event(one, 'x', 'delayed', NULL, false);
  PERFORM t.is((SELECT status FROM public.certificate_emails WHERE id = one), 'delivered', 'never moves back');
  one := (g->'emails'->1->>'id')::uuid; SELECT certificate_id INTO cert FROM public.certificate_emails WHERE id = one;
  PERFORM public.record_email_event(one, 'x', 'bounced', 'Unknown user', true);
  PERFORM t.is((public.queue_certificate_emails(NULL, cert)->>'suppressed')::int, 1, 'a bounced address is not tried again');
  PERFORM t.is((public.queue_certificate_emails(NULL, cert, 'fixed@site.in')->>'queued')::int, 1, 'a corrected address is');
  PERFORM t.is((public.get_batch_email_status(batch)->'statuses'->>'queued')::int, 1, 'status by recipient');
  PERFORM t.fails(format('SELECT public.queue_certificate_emails(NULL, %L, ''bad'')', cert), 'PT400');
  PERFORM t.is(public.record_email_event(gen_random_uuid(), 'x', 'delivered', NULL, false), false, 'unknown email');
  PERFORM t.login(t.person('nosy@else.in'));
  PERFORM t.fails(format('SELECT public.queue_certificate_emails(%L)', batch), '42501');
END $$;
ROLLBACK;
