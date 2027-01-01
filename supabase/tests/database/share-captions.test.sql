BEGIN;
DO $$
DECLARE a uuid := t.person('caption@share.in'); org uuid := t.org(a, 'Caption Institute'); batch uuid; cert public.certificates; place text; lang text;
  places text[] := ARRAY['linkedin_post', 'whatsapp', 'instagram_story', 'instagram_post', 'facebook', 'x', 'telegram'];
BEGIN
  PERFORM t.login(a);
  -- An institute's words are kept on any plan and reach recipients only from Growth upwards.
  UPDATE public.organizations SET share_caption = 'I finished {certificate} at {issuer}.', language = 'bn' WHERE id = org;
  PERFORM t.fails(format('UPDATE public.organizations SET share_caption = ''  '' WHERE id = %L', org), '23514');
  PERFORM t.fails(format('UPDATE public.organizations SET share_caption = repeat(''a'', 301) WHERE id = %L', org), '23514');
  batch := t.issue(org, 1, NULL, gen_random_uuid(), 'c%s@example.com');
  SELECT * INTO cert FROM public.certificates WHERE batch_id = batch;
  PERFORM t.is(public.get_recipient_certificate(cert.recipient_token)->>'share_caption', NULL::text, 'not on the free plan');
  PERFORM t.is(public.get_recipient_certificate(cert.recipient_token)->>'language', 'bn', 'the certificate carries the institute''s language');
  INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'starter');
  PERFORM t.is(public.get_recipient_certificate(cert.recipient_token)->>'share_caption', NULL::text, 'not on Starter');
  PERFORM t.is((public.get_recipient_certificate(cert.recipient_token)->>'show_qertiva')::boolean, true, 'Starter pictures carry our name');
  FOREACH place IN ARRAY ARRAY['growth', 'institute', 'enterprise'] LOOP
    UPDATE public.account_plans SET plan = place WHERE account_id = a;
    PERFORM t.is(public.get_recipient_certificate(cert.recipient_token)->>'share_caption', 'I finished {certificate} at {issuer}.', place || ' words');
    PERFORM t.is((public.get_recipient_certificate(cert.recipient_token)->>'show_qertiva')::boolean, false, place || ' pictures do not');
  END LOOP;

  -- Every language the app knows can be stored, and nothing else.
  FOREACH lang IN ARRAY ARRAY['en', 'hi', 'mr', 'ta', 'te', 'kn', 'ml', 'bn', 'bho'] LOOP
    UPDATE public.organizations SET language = lang WHERE id = org;
  END LOOP;
  PERFORM t.fails(format('UPDATE public.organizations SET language = ''fr'' WHERE id = %L', org), '23514');

  -- Each platform is recorded under its own name and reaches the institute's report.
  EXECUTE 'SET LOCAL ROLE anon';
  FOREACH place IN ARRAY places LOOP PERFORM public.log_recipient_share(cert.recipient_token, place); END LOOP;
  PERFORM public.log_recipient_share(cert.recipient_token, 'facebook');
  EXECUTE 'RESET ROLE';
  PERFORM t.is(public.get_certificate_journey(org)->'platforms',
    '{"linkedin_post": 1, "whatsapp": 1, "instagram_story": 1, "instagram_post": 1, "facebook": 2, "x": 1, "telegram": 1}'::jsonb, 'shares by platform');
  PERFORM t.is((public.get_certificate_journey(org)->>'shares')::int, 8, 'every share is in the total');
END $$;
ROLLBACK;
