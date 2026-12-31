BEGIN;
DO $$
DECLARE a uuid := t.person('a@export.in'); b uuid := t.person('b@export.in'); org uuid; batch uuid; open_link text; locked text; id_ uuid; page jsonb; n integer;
BEGIN
  org := t.org(a, 'Export Institute'); PERFORM t.org(b, 'Other Institute');
  PERFORM t.login(a); batch := t.issue(org, 3);

  -- Off, then Growth only, and only for an admin of that workspace.
  PERFORM t.fails(format('SELECT public.create_export_link(%L, 7)', batch), 'PT403');
  UPDATE public.feature_switches SET enabled = true WHERE name = 'export_links';
  PERFORM t.fails(format('SELECT public.create_export_link(%L, 7)', batch), 'PT403');
  INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'growth');
  PERFORM t.login(b); PERFORM t.fails(format('SELECT public.create_export_link(%L, 7)', batch), '42501');
  PERFORM t.is(public.list_export_links(batch), NULL::jsonb, 'another workspace sees no links');
  PERFORM t.login(a);
  PERFORM t.fails(format('SELECT public.create_export_link(%L, 31)', batch), 'PT400');
  PERFORM t.fails(format('SELECT public.create_export_link(%L, 7, %L)', batch, 'short'), 'PT400');

  -- Without a password: details, then the certificates, without any contact details.
  open_link := public.create_export_link(batch, 7);
  PERFORM t.is(public.list_export_links(batch)::text LIKE '%' || open_link || '%', false, 'the link is never listed again');
  PERFORM t.is(public.get_export_link(open_link)->>'total', '3', 'size shown');
  page := public.open_export_link(open_link);
  PERFORM t.is(jsonb_array_length(page->'certificates'), 3, 'three certificates');
  PERFORM t.is(page->'certificates'->0 ?| ARRAY['recipient_email', 'recipient_phone', 'recipient_token'], false, 'no contact details or private link');
  PERFORM t.is(jsonb_array_length(public.open_export_link(open_link, NULL, 3)->'certificates'), 0, 'then the end');
  PERFORM t.is(public.list_export_links(batch)->0->>'downloads', '1', 'later pages are the same download');

  -- A revoked certificate leaves the link at once.
  UPDATE public.certificates SET status = 'revoked' WHERE id = (SELECT id FROM public.certificates WHERE batch_id = batch LIMIT 1);
  PERFORM t.is(jsonb_array_length(public.open_export_link(open_link)->'certificates'), 2, 'revoked left out');

  -- With a password: nothing about the batch until it is right, and ten wrong tries lock it.
  locked := public.create_export_link(batch, 7, 'board-2027');
  PERFORM t.is(public.get_export_link(locked)->>'needs_password', 'true', 'asks'); PERFORM t.is(public.get_export_link(locked)->>'batch', NULL::text, 'and says no more');
  PERFORM t.is(public.open_export_link(locked)->>'problem', 'password', 'missing'); PERFORM t.is(public.open_export_link(locked, 'Board-2027')->>'problem', 'password', 'wrong');
  PERFORM t.is(jsonb_array_length(public.open_export_link(locked, 'board-2027')->'certificates'), 2, 'right');
  FOR n IN 1..10 LOOP PERFORM t.is(public.open_export_link(locked, 'guess')->>'problem', 'password', 'guess'); END LOOP;
  PERFORM t.is(public.open_export_link(locked, 'board-2027')->>'problem', 'locked', 'locked even for the right one');
  UPDATE public.export_links SET locked_until = now() - interval '1 second' WHERE password_hash IS NOT NULL;
  PERFORM t.is(public.open_export_link(locked, 'board-2027') ? 'certificates', true, 'open again later');

  -- It ends by itself, by hand, and with the switch.
  SELECT id INTO id_ FROM public.export_links WHERE password_hash IS NULL;
  PERFORM t.login(b); PERFORM t.fails(format('SELECT public.end_export_link(%L)', id_), '42501'); PERFORM t.login(a);
  PERFORM public.end_export_link(id_);
  PERFORM t.is(public.get_export_link(open_link), NULL::jsonb, 'ended'); PERFORM t.is(public.open_export_link(open_link)->>'problem', 'ended', 'ended');
  UPDATE public.export_links SET ends_at = now() - interval '1 day';
  PERFORM t.is(public.open_export_link(locked, 'board-2027')->>'problem', 'ended', 'past its day');
END;
$$;
ROLLBACK;
