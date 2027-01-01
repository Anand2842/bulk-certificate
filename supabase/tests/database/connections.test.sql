BEGIN;
DO $$
DECLARE a uuid := t.person('a@connect.in'); b uuid := t.person('b@connect.in'); org uuid; other uuid; hook text; key text; hash text; work jsonb; item jsonb; cert uuid; n integer; page jsonb; id_ uuid;
  every text[] := ARRAY['lead.created', 'lead.updated', 'certificate.expiring', 'certificate.expired', 'certificate.extended'];
BEGIN
  org := t.org(a, 'Connect Institute'); other := t.org(b, 'Other Institute');
  PERFORM t.login(a); id_ := t.issue(org, 1); SELECT id INTO cert FROM public.certificates WHERE batch_id = id_;

  -- Off, then on for Growth only, and only for an admin.
  PERFORM t.fails(format('SELECT public.add_webhook(%L, %L, %L)', org, 'https://example.com/hook', every), 'PT403');
  UPDATE public.feature_switches SET enabled = true WHERE name IN ('connections', 'scan_offers');
  PERFORM t.fails(format('SELECT public.add_api_key(%L, %L)', org, 'Office'), 'PT403');
  INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'growth');
  PERFORM t.login(b); PERFORM t.fails(format('SELECT public.add_api_key(%L, %L)', org, 'Office'), '42501'); PERFORM t.is(public.list_connections(org), NULL::jsonb, 'another workspace sees nothing');
  PERFORM t.login(a);
  PERFORM t.fails(format('SELECT public.add_webhook(%L, %L, %L)', org, 'http://example.com/hook', every), '23514');
  PERFORM t.fails(format('SELECT public.add_webhook(%L, %L, %L)', org, 'https://10.0.0.1/hook', every), '23514');
  PERFORM t.fails(format('SELECT public.add_webhook(%L, %L, %L)', org, 'https://localhost/hook', every), '23514');
  PERFORM t.fails(format('SELECT public.add_webhook(%L, %L, %L)', org, 'https://example.com/hook', ARRAY['anything']), '23514');
  hook := public.add_webhook(org, 'https://example.com/hook', every); PERFORM t.is(hook LIKE 'whsec_%', true, 'the secret is given once');
  PERFORM t.is(public.list_connections(org)::text LIKE '%' || hook || '%', false, 'and never listed again');

  -- An enquiry reaches the webhook with what the issuer already sees.
  INSERT INTO public.scan_leads (organization_id, certificate_id, name, phone, consent) VALUES (org, cert, 'Asha Rao', '919876543210', 'I agree') RETURNING id INTO id_;
  UPDATE public.scan_leads SET status = 'contacted' WHERE id = id_;
  work := public.claim_webhook_deliveries(); PERFORM t.is(jsonb_array_length(work), 2, 'created and updated');
  PERFORM t.is(public.claim_webhook_deliveries(), NULL::jsonb, 'nobody else gets the same work');
  SELECT w INTO item FROM jsonb_array_elements(work) AS w WHERE w->>'event' = 'lead.created';
  PERFORM t.is(item->'payload'->>'phone', '919876543210', 'phone'); PERFORM t.is(item->'payload'->>'course', 'Tally', 'course'); PERFORM t.is(item->>'secret', hook, 'secret for signing');
  PERFORM public.finish_webhook_delivery((item->>'id')::uuid, true, '200');
  PERFORM t.is((SELECT payload ? 'phone' FROM public.webhook_deliveries WHERE id = (item->>'id')::uuid), false, 'personal details go once delivered');

  -- Six tries, then it stops trying.
  SELECT w INTO item FROM jsonb_array_elements(work) AS w WHERE w->>'event' = 'lead.updated';
  FOR n IN 1..6 LOOP
    PERFORM public.finish_webhook_delivery((item->>'id')::uuid, false, '500');
    UPDATE public.webhook_deliveries SET next_try = now() WHERE id = (item->>'id')::uuid;
    IF n < 6 THEN PERFORM t.is(jsonb_array_length(public.claim_webhook_deliveries()), 1, 'tried again'); END IF;
  END LOOP;
  PERFORM t.is((SELECT status FROM public.webhook_deliveries WHERE id = (item->>'id')::uuid), 'failed', 'given up');
  PERFORM t.is(public.claim_webhook_deliveries(), NULL::jsonb, 'not tried again');

  -- The API.
  key := public.add_api_key(org, 'Office'); hash := encode(sha256(convert_to(key, 'UTF8')), 'hex');
  PERFORM t.is((SELECT count(*)::integer FROM public.api_keys WHERE key_hash = key), 0, 'the key is not stored');
  PERFORM t.is(public.api_read(hash, 'stats')->>'issued', '1', 'stats');
  PERFORM t.is(public.api_read(hash, 'stats'), public.get_certificate_journey(org) - 'full' - 'courses' - 'branches', 'the API and the dashboard say the same');
  PERFORM t.is(public.api_read(hash, 'leads')->'leads'->0->>'name', 'Asha Rao', 'enquiries');
  PERFORM t.fails(format('SELECT public.api_read(%L, %L)', hash, 'certificates'), 'PT403');
  UPDATE public.account_plans SET plan = 'institute' WHERE account_id = a;
  page := public.api_read(hash, 'certificates'); PERFORM t.is(jsonb_array_length(page->'certificates'), 1, 'records for Institute');
  PERFORM t.is(public.api_read(hash, 'certificates', (page->'certificates'->0->>'issued_at')::timestamptz)->'certificates', '[]'::jsonb, 'nothing after the last');
  PERFORM t.fails(format('SELECT public.api_read(%L, %L)', hash, 'secrets'), 'PT404'); PERFORM t.fails(format('SELECT public.api_read(%L, %L)', 'wrong', 'stats'), 'PT401');
  UPDATE public.api_calls SET calls = 60; PERFORM t.fails(format('SELECT public.api_read(%L, %L)', hash, 'stats'), 'PT429'); DELETE FROM public.api_calls;
  UPDATE public.account_plans SET plan = 'starter' WHERE account_id = a; PERFORM t.fails(format('SELECT public.api_read(%L, %L)', hash, 'stats'), 'PT403');
  PERFORM public.remove_connection(org, 'key', (SELECT id FROM public.api_keys WHERE organization_id = org));
  PERFORM t.fails(format('SELECT public.api_read(%L, %L)', hash, 'stats'), 'PT401');
  UPDATE public.account_plans SET plan = 'growth' WHERE account_id = a;

  -- The CRM answer belongs to whoever started it, once.
  id_ := public.start_crm_connection(org); PERFORM t.is(public.use_crm_state(id_), org, 'the workspace that started'); PERFORM t.is(public.use_crm_state(id_), NULL::uuid, 'once');
  PERFORM public.save_crm_connection(org, 'https://accounts.zoho.in', 'https://www.zohoapis.in', 'secret-refresh'); PERFORM t.is(public.list_connections(org)::text LIKE '%secret-refresh%', false, 'the CRM key is not listed');
  INSERT INTO public.scan_leads (organization_id, certificate_id, name, phone, consent) VALUES (org, cert, 'Ravi', '919876543211', 'I agree');
  PERFORM t.is((SELECT count(*)::integer FROM jsonb_array_elements(public.claim_webhook_deliveries()) AS w WHERE w->'crm'->>'refresh_token' = 'secret-refresh'), 1, 'sent to the CRM too');
END $$;
SET LOCAL ROLE authenticated;
SELECT t.fails('SELECT * FROM public.webhooks', '42501'), t.fails('SELECT * FROM public.api_keys', '42501'), t.fails('SELECT * FROM public.crm_connections', '42501'),
  t.fails('SELECT public.claim_webhook_deliveries()', '42501'), t.fails('SELECT public.api_read(''x'', ''stats'')', '42501');
ROLLBACK;
