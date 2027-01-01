BEGIN;
DO $$
DECLARE a uuid := t.person('owner@client.in'); staff uuid := t.person('help@qertiva.in'); org uuid; other uuid; batch uuid; cert public.certificates; press uuid := gen_random_uuid(); s jsonb; before jsonb; fn text;
BEGIN
  -- The totals cover every organisation, so they are compared with what was there before.
  INSERT INTO public.support_staff (user_id) VALUES (staff); PERFORM t.login(staff); before := public.support_scoreboard(30);
  org := t.org(a, 'Client Academy'); PERFORM t.login(a); batch := t.issue(org, 5);
  SELECT * INTO cert FROM public.certificates WHERE batch_id = batch LIMIT 1;
  FOREACH fn IN ARRAY ARRAY['support_search(''client'')', format('support_organization(%L)', org), 'support_certificate(''x'')',
    format('support_adjust(%L, ''paid'', 100, ''because'', %L)', org, press), 'support_review_queue()', format('support_set_review(%L, ''cleared'', ''because'')', org),
    format('support_manage_certificate(%L, ''revoke'', ''because'', %L)', cert.id, press), 'support_set_phone_check(true, ''because'')', 'support_scoreboard(30)'] LOOP
    PERFORM t.fails('SELECT * FROM public.' || fn, '42501');
  END LOOP;
  -- Naming the organisation in the setting does nothing for someone who is not staff.
  other := t.person('sneaky@else.in'); PERFORM t.login(other);
  PERFORM set_config('qertiva.support_organization', org::text, true);
  PERFORM t.is(public.is_org_admin(other, org), false, 'setting without staff access');
  PERFORM set_config('qertiva.support_organization', '', true);

  PERFORM t.login(staff);
  PERFORM t.is((SELECT organization_id FROM public.support_search('owner@client')), org, 'by email');
  PERFORM t.is((SELECT organization_id FROM public.support_search('client aca')), org, 'by name');
  PERFORM t.is((SELECT organization_id FROM public.support_search(lower(cert.serial_number))), org, 'by code');
  PERFORM t.is(public.support_organization(org)->'owner'->>'email', 'owner@client.in', 'details');
  PERFORM t.is(public.support_certificate(cert.serial_number)->>'status', 'active', 'certificate');

  PERFORM public.support_adjust(org, 'free', 50, 'Workshop goodwill', press);
  PERFORM public.support_adjust(org, 'free', 50, 'Workshop goodwill', press);
  PERFORM t.is(public.available_certificates(a), 145, 'one press counts once');
  PERFORM public.support_adjust(org, 'paid', 10, 'Goodwill credits', gen_random_uuid());
  PERFORM t.fails(format('SELECT public.support_adjust(%L, ''paid'', -11, ''Too much'', gen_random_uuid())', org), 'PT409');
  PERFORM t.fails(format('SELECT public.support_adjust(%L, ''paid'', 1, '''', gen_random_uuid())', org), '23514');
  UPDATE public.free_allowances SET started_at = now() - interval '13 months' WHERE allowance_key = 'domain:client.in';
  PERFORM t.is(public.available_certificates(a), 110, 'extra free certificates end with the year');

  PERFORM public.support_manage_certificate(cert.id, 'reissue', 'Name spelt wrong', gen_random_uuid(), 'Correct Name');
  PERFORM t.is((SELECT status FROM public.certificates WHERE id = cert.id), 'reissued', 'reissued for the customer');
  PERFORM t.is((SELECT count(*)::int FROM public.certificates WHERE recipient_name = 'Correct Name' AND organization_id = org), 1, 'replacement');
  PERFORM t.is((SELECT DISTINCT actor_id FROM public.certificate_lifecycle_events WHERE certificate_id = cert.id), staff, 'history names the staff member');
  PERFORM t.is(public.is_org_admin(staff, org), false, 'access ends with the action');
  PERFORM t.is(jsonb_array_length(public.support_organization(org)->'actions'), 3, 'audit trail');
  PERFORM public.support_set_review(org, 'held', 'Looks like farming');
  PERFORM t.is(public.available_certificates(a), 10, 'held');
  PERFORM t.fails('SELECT public.support_set_phone_check(true, ''because'')', '42501');

  PERFORM public.log_certificate_verification(cert.serial_number, 'x');
  s := public.support_scoreboard(30);
  PERFORM t.is((SELECT jsonb_object_agg(f.key, f.value::int - (before->'funnel'->>f.key)::int) FROM jsonb_each_text(s->'funnel') AS f),
    '{"signed_up":1,"confirmed":1,"issued":1,"batched":1,"scanned":1,"paid":0}'::jsonb, 'funnel');
  PERFORM t.is((s->>'certificates')::int - (before->>'certificates')::int, 6, 'certificates');
END $$;
ROLLBACK;
