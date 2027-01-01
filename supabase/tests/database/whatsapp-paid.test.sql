BEGIN;
-- D3 Off until the switch is on, then Rs 0.30 a message, once, and never for one that was not sent.
DO $$
DECLARE a uuid := t.person('p@paid.in'); org uuid; batch uuid; second uuid; design uuid; made jsonb; g jsonb; ids uuid[]; cert uuid; n integer;
BEGIN
  PERFORM t.is((public.get_features()->>'whatsapp')::boolean, false, 'off by default');
  org := t.org(a, 'Paid Institute'); PERFORM t.login(a); INSERT INTO public.certificate_credit_accounts VALUES (a, 1000);
  batch := t.issue(org, 120); second := t.issue(org, 30);
  UPDATE public.certificates SET recipient_phone = (9000000000 + substring(recipient_name FROM '\d+')::bigint)::text WHERE organization_id = org;
  PERFORM t.fails(format('SELECT public.queue_certificate_whatsapp(%L, _consent => true)', batch), 'PT403'); PERFORM t.fails(format('SELECT public.create_whatsapp_order(%L, 100)', org), 'PT403');
  UPDATE public.feature_switches SET enabled = true WHERE name = 'whatsapp';
  PERFORM t.fails(format('SELECT public.create_whatsapp_order(%L, 100)', org), 'PT403'); -- never with the Free plan
  INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'starter');
  PERFORM t.fails(format('SELECT public.queue_certificate_whatsapp(%L, _consent => true)', batch), 'PT402');
  PERFORM t.is((SELECT count(*)::int FROM public.certificate_whatsapp) + (SELECT count(*)::int FROM public.whatsapp_charges), 0, 'nothing is queued or charged without money');

  -- Buying: the price comes from here, and a payment counts once.
  PERFORM t.fails(format('SELECT public.create_whatsapp_order(%L, 99)', org), 'PT400'); PERFORM t.fails(format('SELECT public.create_whatsapp_order(%L, NULL)', org), 'PT400');
  made := public.create_whatsapp_order(org, 130);
  PERFORM t.is((made->>'amount_paise')::int, 3900, '130 messages cost Rs 39');
  PERFORM t.is(public.link_whatsapp_order((made->>'id')::uuid, 'order_w'), true, 'linked'); PERFORM t.is(public.link_whatsapp_order((made->>'id')::uuid, 'order_z'), false, 'once');
  PERFORM t.is((public.get_batch_whatsapp_status(batch)->>'left')::int, 0, 'not paid yet');
  PERFORM t.fails('SELECT public.settle_whatsapp_order(''order_w'', ''pay_w'', 100)', 'PT409');
  PERFORM t.is(public.settle_whatsapp_order('order_w', 'pay_w', 3900), 130, 'paid'); PERFORM t.is(public.settle_whatsapp_order('order_w', 'pay_w', 3900), 130, 'told twice');
  PERFORM t.fails('SELECT public.settle_whatsapp_order(''order_w'', ''pay_other'', 3900)', 'PT409'); PERFORM t.is(public.settle_whatsapp_order('order_none', 'pay', 1), NULL, 'another kind of order');
  PERFORM t.is((public.get_batch_whatsapp_status(batch)->>'left')::int, 130, '130 messages to use, not 260');

  PERFORM t.is((public.queue_certificate_whatsapp(batch, _consent => true)->>'queued')::int, 120, 'queued');
  PERFORM t.is((SELECT sum(amount_paise)::int FROM public.whatsapp_charges), 3600, '120 x Rs 0.30 = Rs 36'); PERFORM t.is((public.get_batch_whatsapp_status(batch)->>'left')::int, 10, '10 left');
  PERFORM public.queue_certificate_whatsapp(batch, _consent => true);
  PERFORM t.is((SELECT sum(amount_paise)::int FROM public.whatsapp_charges), 3600, 'pressing send twice costs nothing more');
  PERFORM t.fails(format('SELECT public.queue_certificate_whatsapp(%L, _consent => true)', second), 'PT402'); -- 30 wanted, 10 left
  PERFORM t.is((SELECT count(*)::int FROM public.certificate_whatsapp WHERE batch_id = second), 0, 'a batch is not sent in part');

  -- Switched off while messages wait: none leaves.
  UPDATE public.feature_switches SET enabled = false WHERE name = 'whatsapp'; PERFORM t.is(public.claim_certificate_whatsapp(), NULL::jsonb, 'off stops the queue'); UPDATE public.feature_switches SET enabled = true WHERE name = 'whatsapp';
  g := public.claim_certificate_whatsapp(); SELECT array_agg((x->>'id')::uuid) INTO ids FROM jsonb_array_elements(g->'messages') AS x;
  PERFORM public.finish_certificate_whatsapp((g->>'group_id')::uuid, (SELECT jsonb_agg(CASE x.at WHEN 1 THEN jsonb_build_object('id', x.id, 'status', 'failed', 'detail', 'Not on WhatsApp') WHEN 2 THEN jsonb_build_object('id', x.id, 'status', 'unconfirmed')
    WHEN 3 THEN jsonb_build_object('id', x.id, 'status', 'queued') ELSE jsonb_build_object('id', x.id, 'status', 'sent', 'provider_id', 'w' || x.at) END) FROM unnest(ids) WITH ORDINALITY AS x(id, at)));
  PERFORM t.is((public.get_batch_whatsapp_status(batch)->>'left')::int, 11, 'the refused one is given back; the unclear one and the one that waits are not');
  PERFORM public.record_whatsapp_events(jsonb_build_array(jsonb_build_object('id', ids[4], 'provider_id', 'w4', 'status', 'delivered'), jsonb_build_object('id', ids[4], 'provider_id', 'w4', 'status', 'read'), jsonb_build_object('id', ids[4], 'provider_id', 'w4', 'status', 'read'),
    jsonb_build_object('id', ids[5], 'provider_id', 'w5', 'status', 'failed', 'detail', 'Undeliverable')), '{}');
  PERFORM t.is((SELECT count(*)::int FROM public.whatsapp_charges WHERE message_id = ids[4] AND returned_at IS NULL), 1, 'sent, delivered and read is one charge');
  PERFORM t.is((public.get_batch_whatsapp_status(batch)->>'left')::int, 12, 'failed after it was sent: given back');
  PERFORM public.record_whatsapp_events(jsonb_build_array(jsonb_build_object('id', ids[5], 'status', 'delivered')), '{}');
  PERFORM t.is((public.get_batch_whatsapp_status(batch)->>'left')::int, 11, 'it did arrive after all: charged again, once');
  PERFORM t.is((SELECT status FROM public.certificate_whatsapp WHERE id = ids[4]), 'read', 'the status');

  -- No news for two days: the money comes back. News after that counts.
  UPDATE public.certificate_whatsapp SET updated_at = now() - interval '3 days' WHERE id = ids[2];
  PERFORM public.record_whatsapp_events('[]', ARRAY[(SELECT phone FROM public.certificate_whatsapp WHERE status = 'queued' ORDER BY created_at DESC, id DESC LIMIT 1)]);
  PERFORM public.claim_certificate_whatsapp();
  PERFORM t.is((public.get_batch_whatsapp_status(batch)->>'left')::int, 13, 'the unclear one, and one person who replied STOP while waiting');
  PERFORM public.record_whatsapp_events(jsonb_build_array(jsonb_build_object('id', ids[2], 'status', 'sent')), '{}');
  PERFORM t.is((public.get_batch_whatsapp_status(batch)->>'left')::int, 12, 'late news');
  -- Old messages are not sent after a long stop.
  UPDATE public.certificate_whatsapp SET created_at = now() - interval '4 days' WHERE status = 'queued'; SELECT count(*) INTO n FROM public.certificate_whatsapp WHERE status = 'queued';
  PERFORM t.is(public.claim_certificate_whatsapp(), NULL::jsonb, 'too old'); PERFORM t.is((public.get_batch_whatsapp_status(batch)->>'left')::int, 12 + n, 'and given back');

  -- STOP holds for the next batch.
  INSERT INTO public.whatsapp_opt_outs SELECT public.whatsapp_number(recipient_phone) FROM public.certificates WHERE batch_id = second AND recipient_name = 'Person 7' ON CONFLICT DO NOTHING;
  UPDATE public.certificates SET recipient_phone = '12' WHERE batch_id = second AND recipient_name = 'Person 8'; UPDATE public.certificates SET valid_until = now() - interval '1 day' WHERE batch_id = second AND recipient_name = 'Person 9';
  n := (public.get_batch_whatsapp_status(second)->>'to_send')::int; made := public.queue_certificate_whatsapp(second, _consent => true);
  PERFORM t.is(n < 28 AND (made->>'stopped')::int > 0, true, 'the next batch leaves them out'); PERFORM t.is((made->>'queued')::int, n, 'the page asks for the money of exactly the messages that are sent');
  PERFORM t.is((public.get_batch_whatsapp_status(second)->>'to_send')::int, 0, 'and for nothing more afterwards');
  SELECT certificate_id INTO cert FROM public.certificate_whatsapp WHERE id = ids[1];
  PERFORM public.queue_certificate_whatsapp(NULL, cert, '98200 00001', true);
  PERFORM t.is((SELECT count(*)::int FROM public.whatsapp_charges AS c JOIN public.certificate_whatsapp AS m ON m.id = c.message_id WHERE m.certificate_id = cert AND c.returned_at IS NULL), 1, 'a new try after a failure is one charge, not two');
  PERFORM t.is((SELECT count(*)::int FROM public.certificate_whatsapp AS m WHERE NOT EXISTS (SELECT 1 FROM public.whatsapp_charges AS c WHERE c.message_id = m.id)), 0, 'every message has its line');

  PERFORM t.login(t.person('nosy@paid.in')); PERFORM t.fails(format('SELECT public.create_whatsapp_order(%L, 100)', org), '42501');
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM t.fails('SELECT public.settle_whatsapp_order(''a'', ''b'', 1)', '42501'); PERFORM t.fails('SELECT * FROM public.whatsapp_charges', '42501'); PERFORM t.fails(format('SELECT public.whatsapp_balance_paise(%L)', org), '42501');
  EXECUTE 'RESET ROLE';
END $$;
ROLLBACK;
