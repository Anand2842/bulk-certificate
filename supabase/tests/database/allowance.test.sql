BEGIN;
DO $$
DECLARE a uuid; b uuid; c uuid; org_a uuid; org_a2 uuid; org_b uuid; org_c uuid; usage jsonb; request uuid := gen_random_uuid(); batch uuid;
BEGIN
  -- Keys: one per organisation, one per mailbox at a public provider.
  PERFORM t.is(public.free_allowance_key('Asha@mail.Acme.co.in'), 'domain:acme.co.in', 'co.in domain');
  PERFORM t.is(public.free_allowance_key('x@acme.in'), public.free_allowance_key('y@hr.acme.in'), 'same organisation');
  PERFORM t.is(public.free_allowance_key('a.b+1@gmail.com'), 'mail:ab@gmail.com', 'gmail alias');
  PERFORM t.is(public.email_domain_kind('x.mailinator.com'), 'disposable', 'subdomain of a throwaway domain');
  PERFORM t.is(public.email_domain_kind('acme.in'), NULL::text, 'ordinary domain');

  -- 250 a year, QR included, used before bought credits, and never exceeded.
  a := t.person('asha@acme.in'); org_a := t.org(a, 'Acme Academy');
  PERFORM t.login(a);
  usage := public.get_certificate_usage(org_a);
  PERFORM t.is((usage->>'free_left')::int, 250, 'new organisation');
  PERFORM t.is(usage->>'resets_at', NULL::text, 'the year starts with the first certificate');
  batch := t.issue(org_a, 60, NULL, request);
  PERFORM t.is(t.issue(org_a, 60, NULL, request), batch, 'retry returns the same batch');
  usage := public.get_certificate_usage(org_a);
  PERFORM t.is((usage->>'free_used')::int, 60, 'a retry is not charged again');
  PERFORM t.is((usage->>'resets_at')::timestamptz, now() + interval '1 year', 'reset date');
  PERFORM t.fails(format('SELECT t.issue(%L, 191)', org_a), 'PT402');
  PERFORM t.is((public.get_certificate_usage(org_a)->>'free_used')::int, 60, 'a refused batch costs nothing');

  -- A second workspace or a colleague shares the same 250.
  org_a2 := t.org(a, 'Acme Second');
  PERFORM t.is(public.certificate_credit_balance(org_a2), 190, 'second workspace');
  b := t.person('ravi@acme.in'); org_b := t.org(b, 'Acme Training');
  PERFORM t.login(b);
  PERFORM t.is(public.certificate_credit_balance(org_b), 190, 'colleague at the same domain');
  PERFORM t.issue(org_b, 190);
  PERFORM t.fails(format('SELECT t.issue(%L, 1)', org_b), 'PT402');

  -- Bought credits top up what the allowance does not cover.
  INSERT INTO public.certificate_credit_accounts VALUES (b, 5);
  PERFORM t.issue(org_b, 5);
  PERFORM t.fails(format('SELECT t.issue(%L, 1)', org_b), 'PT402');
  PERFORM t.is((SELECT sum(free_change)::int FROM public.certificate_credit_entries WHERE allowance_key = 'domain:acme.in'), -250, 'ledger, free');
  PERFORM t.is((SELECT sum(paid_change)::int FROM public.certificate_credit_entries WHERE account_id = b), -5, 'ledger, bought');

  -- The allowance returns a year later. Bought credits are untouched.
  UPDATE public.free_allowances SET started_at = now() - interval '1 year 1 day' WHERE allowance_key = 'domain:acme.in';
  PERFORM t.is(public.certificate_credit_balance(org_b), 250, 'new year');
  PERFORM t.issue(org_b, 30);
  PERFORM t.is(public.certificate_credit_balance(org_b), 220, 'second year');
  PERFORM t.is((public.get_certificate_usage(org_b)->>'resets_at')::timestamptz, now() - interval '1 year 1 day' + interval '2 years', 'second reset date');

  -- Changing email does not bring a new allowance.
  UPDATE auth.users SET email = 'ravi@another.in' WHERE id = b;
  PERFORM t.is(public.certificate_credit_balance(org_b), 220, 'changed email');

  -- No free certificates before the address is confirmed, or on a throwaway one.
  c := t.person('new@fresh.in', false); org_c := t.org(c, 'Fresh Institute'); PERFORM t.login(c);
  PERFORM t.is(public.get_certificate_usage(org_c)->>'state', 'confirm_email', 'unconfirmed');
  PERFORM t.fails(format('SELECT t.issue(%L, 1)', org_c), 'PT402');
  UPDATE auth.users SET email = 'x@mailinator.com', email_confirmed_at = now() WHERE id = c;
  PERFORM t.is(public.get_certificate_usage(org_c)->>'state', 'disposable_email', 'throwaway');
  PERFORM t.fails(format('SELECT t.issue(%L, 1)', org_c), 'PT402');

  -- The phone switch is off by default and works when turned on.
  UPDATE auth.users SET email = 'new@fresh.in' WHERE id = c;
  PERFORM t.is(public.certificate_credit_balance(org_c), 250, 'switch off');
  UPDATE public.product_settings SET require_phone = true;
  PERFORM t.is(public.get_certificate_usage(org_c)->>'state', 'confirm_phone', 'switch on');
  UPDATE auth.users SET phone_confirmed_at = now() WHERE id = c;
  PERFORM t.is(public.certificate_credit_balance(org_c), 250, 'phone confirmed');
  UPDATE public.product_settings SET require_phone = false;
END $$;

-- Farming: the same issuer signing up again with another mailbox.
DO $$
DECLARE first uuid; second uuid; org1 uuid; org2 uuid; usage jsonb;
BEGIN
  first := t.person('sharma.classes@gmail.com'); org1 := t.org(first, 'My Organization'); PERFORM t.login(first);
  PERFORM t.issue(org1, 100, 'Sharma Classes');
  second := t.person('sharmaclasses2@gmail.com'); org2 := t.org(second, 'My Organization'); PERFORM t.login(second);
  PERFORM t.fails(format('SELECT t.issue(%L, 26, ''SHARMA  classes.'')', org2), 'PT402');
  usage := public.get_certificate_usage(org2, 'Sharma Classes');
  PERFORM t.is(usage->>'state', 'review', 'same issuer, new mailbox');
  PERFORM t.is((usage->>'free_left')::int, 25, 'a flagged account can still use 25');
  PERFORM t.is((SELECT review_reason FROM public.free_allowances WHERE allowance_key = 'mail:sharmaclasses2@gmail.com'), 'same_issuer', 'queued for review');
  PERFORM t.issue(org2, 25, 'Sharma Classes');
  PERFORM t.fails(format('SELECT t.issue(%L, 1, ''Another Name'')', org2), 'PT402');
  UPDATE public.free_allowances SET status = 'cleared' WHERE allowance_key = 'mail:sharmaclasses2@gmail.com';
  PERFORM t.is(public.certificate_credit_balance(org2), 225, 'cleared by support');
  UPDATE public.free_allowances SET status = 'held' WHERE allowance_key = 'mail:sharmaclasses2@gmail.com';
  PERFORM t.is(public.certificate_credit_balance(org2), 0, 'held by support');
  PERFORM t.login(first);
  PERFORM t.is(public.get_certificate_usage(org1)->>'state', 'open', 'the first account is not affected');
END $$;

-- The sign-up hook.
DO $$
DECLARE result jsonb; n integer; ids uuid[] := '{}'; id uuid;
BEGIN
  result := public.check_new_user('{"metadata":{"ip_address":"203.0.113.9"},"user":{"id":"7b1fe0a4-4d3b-4b0e-9f58-0d7f5d6c0a01","email":"a@mailinator.com"}}');
  PERFORM t.is(result#>>'{error,http_code}', '422', 'throwaway address refused');
  FOR n IN 1..21 LOOP
    id := t.person('p' || n || '@site' || n || '.in');
    ids := ids || id;
    result := public.check_new_user(jsonb_build_object('metadata', jsonb_build_object('ip_address', '203.0.113.9'),
      'user', jsonb_build_object('id', id, 'email', 'p' || n || '@site' || n || '.in')));
    PERFORM t.is(result ? 'error', n > 20, 'sign-up ' || n);
  END LOOP;
  UPDATE public.signup_attempts AS a SET created_at = now() - make_interval(mins => 30 - array_position(ids, a.user_id)) WHERE a.user_id = ANY(ids);
  PERFORM t.is((SELECT state FROM public.free_allowance_state(ids[4])), 'open', 'fourth account on a network');
  PERFORM t.is((SELECT state FROM public.free_allowance_state(ids[5])), 'review', 'fifth account on a network');
  PERFORM t.is(public.check_new_user('{"metadata":{"ip_address":"not an address"},"user":{"email":"a@b.in"}}'), '{}'::jsonb, 'unknown address allowed');
END $$;

-- What a signed-in user can reach directly.
DO $$
DECLARE a uuid := t.person('z@zeta.in'); victim uuid := t.person('rich@omega.in'); org uuid := t.org(a, 'Zeta');
BEGIN
  PERFORM t.login(a);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM t.fails(format('UPDATE public.organizations SET owner_id = %L WHERE id = %L', victim, org), '42501');
  PERFORM t.fails('SELECT * FROM public.free_allowances', '42501');
  PERFORM t.fails('UPDATE public.certificate_credit_accounts SET balance = 999', '42501');
  PERFORM t.fails(format('SELECT public.charge_certificates(%L, 1, ''issue'')', org), '42501');
  PERFORM t.fails(format('SELECT * FROM public.free_allowance_state(%L)', victim), '42501');
  EXECUTE 'RESET ROLE';
END $$;
ROLLBACK;
