BEGIN;
DO $$
DECLARE a uuid := t.person('o@pages.in'); org uuid; batch uuid; c public.certificates; shown jsonb;
  page jsonb := '{"kind":"marksheet","title":"Marksheet","subjects":[{"name":"Maths","marks":"maths"}],"details":[]}';
  put text := 'UPDATE public.certificate_batch_designs SET render_config = render_config || jsonb_build_object(''pages'', %L::jsonb) WHERE batch_id = %L';
BEGIN
  org := t.org(a, 'Pages Institute'); PERFORM t.login(a); batch := t.issue(org, 2);
  -- Off means off, whatever the plan. A batch without pages is not affected.
  INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'institute');
  PERFORM t.fails(format(put, jsonb_build_array(page), batch), 'PT403');
  EXECUTE format(put, '[]', batch);
  UPDATE public.feature_switches SET enabled = true WHERE name = 'extra_pages';
  -- None on Free and Starter, one on Growth, ten on Institute.
  UPDATE public.account_plans SET plan = 'free' WHERE account_id = a; PERFORM t.fails(format(put, jsonb_build_array(page), batch), 'PT403');
  UPDATE public.account_plans SET plan = 'starter' WHERE account_id = a; PERFORM t.fails(format(put, jsonb_build_array(page), batch), 'PT403');
  UPDATE public.account_plans SET plan = 'growth' WHERE account_id = a; PERFORM t.fails(format(put, jsonb_build_array(page, page), batch), 'PT403');
  EXECUTE format(put, jsonb_build_array(page), batch);
  UPDATE public.account_plans SET plan = 'institute' WHERE account_id = a;
  EXECUTE format(put, (SELECT jsonb_agg(page) FROM generate_series(1, 10)), batch);
  PERFORM t.fails(format(put, (SELECT jsonb_agg(page) FROM generate_series(1, 11)), batch), 'PT403');
  -- Only pages the app can draw.
  PERFORM t.fails(format(put, '{"a":1}', batch), 'PT400');
  PERFORM t.fails(format(put, jsonb_build_array(page || '{"kind":"other"}'), batch), 'PT400');
  PERFORM t.fails(format(put, jsonb_build_array(page || '{"title":""}'), batch), 'PT400');
  -- The verification page gets only the public fields. 'phone' is saved but private.
  SELECT * INTO c FROM public.certificates WHERE batch_id = batch LIMIT 1;
  SELECT to_jsonb(v) INTO shown FROM public.get_certificate_verification_page(c.verification_token) AS v;
  PERFORM t.is(shown->'recipient_data', '{"course": "Tally"}'::jsonb, 'public fields only'); PERFORM t.is(position('pages' IN shown::text), 0, 'and not the page setup');
  -- One person's replacement keeps its pages after the plan or the switch has changed. A new batch does not get them.
  UPDATE public.account_plans SET plan = 'free' WHERE account_id = a; UPDATE public.feature_switches SET enabled = false WHERE name = 'extra_pages';
  PERFORM public.manage_certificate_lifecycle(c.id, 'reissue', 'Lost', gen_random_uuid());
  PERFORM t.is((SELECT count(*) FROM public.certificate_batch_designs WHERE batch_id <> batch AND jsonb_array_length(render_config->'pages') = 10), 1::bigint, 'the replacement has its pages');
END $$;
ROLLBACK;
