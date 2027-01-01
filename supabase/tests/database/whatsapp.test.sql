BEGIN;
DO $$
DECLARE a uuid := t.person('w@sender.in'); org uuid; other uuid; batch uuid; design uuid; r jsonb; g jsonb; one uuid; two uuid; cert uuid; total int := 0; n int;
BEGIN
  -- Numbers as people type them.
  PERFORM t.is(public.whatsapp_number(p), '+919876543210', p) FROM unnest(ARRAY['9876543210', '09876543210', '+91 98765-43210', '91 9876543210', '0091 98765 43210', '(+91) 98765.43210']) AS p;
  PERFORM t.is(public.whatsapp_number('+971 50 123 4567'), '+971501234567', 'other countries need a code');
  PERFORM t.is(public.whatsapp_number(p), NULL, coalesce(p, 'null')) FROM unnest(ARRAY['12345', '1234567890', '+91 12345 67890', '9.87654E+09', '98765432101', 'call me', '', NULL]) AS p;

  INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'starter'); -- WhatsApp is paid only
  UPDATE public.feature_switches SET enabled = true WHERE name = 'whatsapp';
  org := t.org(a, 'Message Institute'); PERFORM t.login(a);
  INSERT INTO public.whatsapp_orders (organization_id, account_id, messages, amount_paise, paid_at) VALUES (org, a, 1000, 30000, now());
  INSERT INTO public.certificate_credit_accounts VALUES (a, 1000);
  design := t.template(org);
  batch := public.issue_certificates(org, 'Batch',
    (SELECT jsonb_agg(jsonb_build_object('template_id', design, 'recipient_name', 'Person ' || i, 'recipient_data', '{}'::jsonb,
      'recipient_phone', CASE i WHEN 1 THEN '' WHEN 2 THEN 'ask his father' WHEN 3 THEN '9000000003' ELSE (9000000000 + i)::text END)) FROM generate_series(1, 503) AS i),
    jsonb_build_array(jsonb_build_object('template_id', design, 'verification_fields', '[]'::jsonb,
      'config', '{"fields":[],"width":842,"height":595,"organizationName":"Message Institute"}'::jsonb)), gen_random_uuid());
  INSERT INTO public.whatsapp_opt_outs VALUES ('+919000000003');

  PERFORM t.fails(format('SELECT public.queue_certificate_whatsapp(%L)', batch), 'PT400'); -- nobody confirmed consent
  PERFORM t.is((SELECT count(*)::int FROM public.certificate_whatsapp), 0, 'nothing queued without consent');
  r := public.queue_certificate_whatsapp(batch, _consent => true);
  PERFORM t.is(r, '{"queued":500,"already":0,"missing":1,"invalid":1,"stopped":1,"inactive":0}'::jsonb, '500 queued');
  PERFORM t.is((public.queue_certificate_whatsapp(batch, _consent => true)->>'queued')::int, 0, 'pressing send twice queues nothing more');
  PERFORM t.is((SELECT count(*)::int FROM public.certificate_whatsapp WHERE consent_by = a), 500, 'who confirmed consent is kept');

  -- A sender that stops halfway: its messages may have arrived, so they are not sent again.
  g := public.claim_certificate_whatsapp();
  PERFORM t.is(jsonb_array_length(g->'messages'), 20, 'groups of 20');
  one := (g->'messages'->0->>'id')::uuid; two := (g->'messages'->1->>'id')::uuid;
  UPDATE public.certificate_whatsapp SET lease_until = now() - interval '1 second' WHERE group_id = (g->>'group_id')::uuid;
  -- Queued people who reply STOP, or whose certificate is revoked, are dropped before sending.
  PERFORM public.record_whatsapp_events('[]', ARRAY['+919000000500', '+919000000500']);
  SELECT id INTO cert FROM public.certificates WHERE batch_id = batch AND recipient_name = 'Person 501';
  PERFORM public.manage_certificate_lifecycle(cert, 'revoke', 'Wrong person', gen_random_uuid());
  LOOP
    g := public.claim_certificate_whatsapp();
    EXIT WHEN g IS NULL;
    total := total + jsonb_array_length(g->'messages');
    -- The second group is refused for now and goes back to the queue once.
    n := coalesce(n, 0) + 1;
    PERFORM public.finish_certificate_whatsapp((g->>'group_id')::uuid, (SELECT jsonb_agg(CASE WHEN n = 2 THEN jsonb_build_object('id', x->>'id', 'status', 'queued')
      ELSE jsonb_build_object('id', x->>'id', 'status', 'sent', 'provider_id', 'w' || (x->>'id')) END) FROM jsonb_array_elements(g->'messages') AS x));
  END LOOP;
  PERFORM t.is(total, 478 + 20, 'everyone else is tried, and the refused group twice');
  PERFORM t.is(public.get_batch_whatsapp_status(batch)->'statuses', '{"sent":478,"failed":2,"unconfirmed":20}'::jsonb, 'status by recipient');
  PERFORM t.is((public.queue_certificate_whatsapp(batch, _consent => true)->>'queued')::int, 0, 'an unconfirmed message is not repeated');

  -- Events in any order, found by our ID or by the provider's.
  PERFORM public.record_whatsapp_events(jsonb_build_array(
    jsonb_build_object('id', one, 'provider_id', 'late', 'status', 'read'), jsonb_build_object('id', one, 'provider_id', 'late', 'status', 'sent'),
    jsonb_build_object('id', gen_random_uuid(), 'status', 'read')), '{}');
  PERFORM t.is((SELECT status || provider_id FROM public.certificate_whatsapp WHERE id = one), 'readlate', 'never moves back, and settles an unconfirmed message');
  SELECT id, certificate_id INTO two, cert FROM public.certificate_whatsapp WHERE status = 'sent' ORDER BY created_at LIMIT 1;
  PERFORM public.record_whatsapp_events(jsonb_build_array(jsonb_build_object('provider_id', 'w' || two, 'status', 'failed', 'detail', 'Blocked', 'stop', true)), '{}');
  PERFORM t.is((public.queue_certificate_whatsapp(NULL, cert, _consent => true)->>'stopped')::int, 1, 'someone who blocked us is not tried again');
  PERFORM t.is((public.queue_certificate_whatsapp(NULL, cert, '98200 00001', true)->>'queued')::int, 1, 'a corrected number is');
  PERFORM t.fails(format('SELECT public.queue_certificate_whatsapp(NULL, %L, ''123'', true)', cert), 'PT400');

  -- A reissue keeps the number.
  PERFORM public.manage_certificate_lifecycle(cert, 'reissue', 'Spelling', gen_random_uuid());
  PERFORM t.is((SELECT recipient_phone FROM public.certificates WHERE organization_id = org AND batch_id <> batch), '+919820000001', 'reissue keeps the number');

  PERFORM t.login(t.person('nosy@else.in'));
  PERFORM t.fails(format('SELECT public.queue_certificate_whatsapp(%L, _consent => true)', batch), '42501');
  PERFORM t.is(public.get_batch_whatsapp_status(batch), NULL, 'strangers see nothing');
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.certificate_whatsapp;
  RESET ROLE;
  PERFORM t.is(n, 0, 'strangers cannot read numbers');
  PERFORM t.login(a);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.certificate_whatsapp;
  PERFORM t.fails('SELECT * FROM public.whatsapp_opt_outs', '42501');
  PERFORM t.fails('SELECT public.claim_certificate_whatsapp()', '42501');
  RESET ROLE;
  PERFORM t.is(n, 501, 'members can');
  INSERT INTO public.support_staff (user_id, role) VALUES (t.person('help@support.in'), 'support');
  PERFORM t.login((SELECT user_id FROM public.support_staff LIMIT 1));
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.certificate_whatsapp;
  RESET ROLE;
  PERFORM t.is(n, 501, 'support can');
END $$;
ROLLBACK;
