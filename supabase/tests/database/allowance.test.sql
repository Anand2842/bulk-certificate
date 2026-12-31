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

  -- 100 a year, QR included, used before bought credits, and never exceeded.
  a := t.person('asha@acme.in'); org_a := t.org(a, 'Acme Academy');
  PERFORM t.login(a);
  usage := public.get_certificate_usage(org_a);
  PERFORM t.is((usage->>'free_left')::int, 100, 'new organisation');
  PERFORM t.is(usage->>'resets_at', NULL::text, 'the year starts with the first certificate');
  batch := t.issue(org_a, 60, NULL, request);
  PERFORM t.is(t.issue(org_a, 60, NULL, request), batch, 'retry returns the same batch');
  usage := public.get_certificate_usage(org_a);
  PERFORM t.is((usage->>'free_used')::int, 60, 'a retry is not charged again');
  PERFORM t.is((usage->>'resets_at')::timestamptz, now() + interval '1 year', 'reset date');
  PERFORM t.fails(format('SELECT t.issue(%L, 41)', org_a), 'PT402');
  PERFORM t.is((public.get_certificate_usage(org_a)->>'free_used')::int, 60, 'a refused batch costs nothing');

  -- A second workspace or a colleague shares the same 100.
  org_a2 := t.org(a, 'Acme Second');
  PERFORM t.is(public.certificate_credit_balance(org_a2), 40, 'second workspace');
  b := t.person('ravi@acme.in'); org_b := t.org(b, 'Acme Training');
  PERFORM t.login(b);
  PERFORM t.is(public.certificate_credit_balance(org_b), 40, 'colleague at the same domain');
  PERFORM t.issue(org_b, 40);
  PERFORM t.fails(format('SELECT t.issue(%L, 1)', org_b), 'PT402');

  -- Bought credits top up what the allowance does not cover.
  INSERT INTO public.certificate_credit_accounts VALUES (b, 5);
  PERFORM t.issue(org_b, 5);
  PERFORM t.fails(format('SELECT t.issue(%L, 1)', org_b), 'PT402');
  PERFORM t.is((SELECT sum(free_change)::int FROM public.certificate_credit_entries WHERE allowance_key = 'domain:acme.in'), -100, 'ledger, free');
  PERFORM t.is((SELECT sum(paid_change)::int FROM public.certificate_credit_entries WHERE account_id = b), -5, 'ledger, bought');

  -- The allowance returns a year later. Bought credits are untouched.
  UPDATE public.free_allowances SET started_at = now() - interval '1 year 1 day' WHERE allowance_key = 'domain:acme.in';
  PERFORM t.is(public.certificate_credit_balance(org_b), 100, 'new year');
  PERFORM t.issue(org_b, 30);
  PERFORM t.is(public.certificate_credit_balance(org_b), 70, 'second year');
  PERFORM t.is((public.get_certificate_usage(org_b)->>'resets_at')::timestamptz, now() - interval '1 year 1 day' + interval '2 years', 'second reset date');

  -- Changing email does not bring a new allowance.
  UPDATE auth.users SET email = 'ravi@another.in' WHERE id = b;
  PERFORM t.is(public.certificate_credit_balance(org_b), 70, 'changed email');

  -- No free certificates before the address is confirmed, or on a throwaway one.
  c := t.person('new@fresh.in', false); org_c := t.org(c, 'Fresh Institute'); PERFORM t.login(c);
  PERFORM t.is(public.get_certificate_usage(org_c)->>'state', 'confirm_email', 'unconfirmed');
  PERFORM t.fails(format('SELECT t.issue(%L, 1)', org_c), 'PT402');
  UPDATE auth.users SET email = 'x@mailinator.com', email_confirmed_at = now() WHERE id = c;
  PERFORM t.is(public.get_certificate_usage(org_c)->>'state', 'disposable_email', 'throwaway');
  PERFORM t.fails(format('SELECT t.issue(%L, 1)', org_c), 'PT402');

  -- The phone switch is off by default and works when turned on.
  UPDATE auth.users SET email = 'new@fresh.in' WHERE id = c;
  PERFORM t.is(public.certificate_credit_balance(org_c), 100, 'switch off');
  UPDATE public.product_settings SET require_phone = true;
  PERFORM t.is(public.get_certificate_usage(org_c)->>'state', 'confirm_phone', 'switch on');
  UPDATE auth.users SET phone_confirmed_at = now() WHERE id = c;
  PERFORM t.is(public.certificate_credit_balance(org_c), 100, 'phone confirmed');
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
  PERFORM t.is(public.certificate_credit_balance(org2), 75, 'cleared by support');
  UPDATE public.free_allowances SET status = 'held' WHERE allowance_key = 'mail:sharmaclasses2@gmail.com';
  PERFORM t.is(public.certificate_credit_balance(org2), 0, 'held by support');
  PERFORM t.login(first);
  PERFORM t.is(public.get_certificate_usage(org1)->>'state', 'open', 'the first account is not affected');
END $$;

-- The edge of the free allowance: 99, 100 and 101.
DO $$
DECLARE a uuid; org uuid; one uuid; print_job uuid := gen_random_uuid();
BEGIN
  a := t.person('head@edge.in'); org := t.org(a, 'Edge Institute'); PERFORM t.login(a);
  PERFORM t.fails(format('SELECT t.issue(%L, 101)', org), 'PT402');
  PERFORM t.is((SELECT count(*)::int FROM public.certificates WHERE organization_id = org), 0, '101 at once: none are issued');
  PERFORM t.issue(org, 99);
  PERFORM t.is((public.get_certificate_usage(org)->>'free_left')::int, 1, 'after 99');
  one := t.issue(org, 1);
  PERFORM t.is((public.get_certificate_usage(org)->>'free_left')::int, 0, 'after 100');
  PERFORM t.is((SELECT r.status FROM public.certificates AS c, public.get_certificate_verification_page(c.verification_token::text) AS r WHERE c.batch_id = one), 'active', 'the 100th has a working QR code');
  PERFORM t.fails(format('SELECT t.issue(%L, 1)', org), 'PT402');
  PERFORM t.fails(format('SELECT public.charge_certificates(%L, 1, ''print'', %L)', org, print_job), 'PT402');
  PERFORM t.is((SELECT count(*)::int FROM public.certificates WHERE organization_id = org), 100, 'the 101st is refused');
  PERFORM t.is((SELECT count(*)::int FROM public.certificates WHERE organization_id = org AND verification_token IS NOT NULL AND serial_number IS NOT NULL), 100, 'every free one has a QR code and number');

  -- With one bought credit the 101st is issued, and only that one is charged.
  INSERT INTO public.certificate_credit_accounts VALUES (a, 1);
  PERFORM t.issue(org, 1);
  PERFORM t.is((SELECT balance FROM public.certificate_credit_accounts WHERE account_id = a), 0, 'the 101st uses the bought credit');

  -- Free ones go first, even when there are enough bought credits for the whole batch.
  a := t.person('head@mixed.in'); org := t.org(a, 'Mixed Institute'); PERFORM t.login(a);
  INSERT INTO public.certificate_credit_accounts VALUES (a, 500);
  PERFORM t.issue(org, 100);
  PERFORM t.is((SELECT balance FROM public.certificate_credit_accounts WHERE account_id = a), 500, 'the first 100 leave bought credits alone');
  PERFORM t.issue(org, 1);
  PERFORM t.is((SELECT balance FROM public.certificate_credit_accounts WHERE account_id = a), 499, 'then bought credits');

  -- Unused free certificates end with the year, however many years pass.
  a := t.person('head@quiet.in'); org := t.org(a, 'Quiet Institute'); PERFORM t.login(a);
  PERFORM t.issue(org, 40);
  UPDATE public.free_allowances SET started_at = now() - interval '1 year' + interval '1 minute' WHERE allowance_key = 'domain:quiet.in';
  PERFORM t.is(public.certificate_credit_balance(org), 60, 'the last minute of the year');
  UPDATE public.free_allowances SET started_at = now() - interval '1 year' WHERE allowance_key = 'domain:quiet.in';
  PERFORM t.is(public.certificate_credit_balance(org), 100, 'a new year is 100, not 160');
  UPDATE public.free_allowances SET started_at = now() - interval '3 years 1 day' WHERE allowance_key = 'domain:quiet.in';
  PERFORM t.fails(format('SELECT t.issue(%L, 101)', org), 'PT402');
  PERFORM t.is(public.certificate_credit_balance(org), 100, 'three quiet years are still 100');
END $$;

-- The checks stop a second free allowance without punishing honest institutes.
DO $$
DECLARE a uuid; b uuid; org uuid; org_b uuid; n integer; usage jsonb;
BEGIN
  -- Six colleagues sign up on one day from the office. They share one allowance and count once.
  FOR n IN 1..6 LOOP
    b := t.person('staff' || n || '@honest.in');
    a := coalesce(a, b);
    INSERT INTO public.signup_attempts (user_id, network_hash, created_at) VALUES (b, 'office', now() - make_interval(mins => 60 - n));
  END LOOP;
  org := t.org(a, 'Honest Institute'); PERFORM t.login(a); PERFORM t.issue(org, 30);
  org_b := t.org(b, 'Honest Institute Pune'); PERFORM t.login(b);
  PERFORM t.is(public.get_certificate_usage(org_b)->>'state', 'open', 'the sixth colleague');
  PERFORM t.login(a);
  PERFORM t.is((public.get_certificate_usage(org)->>'free_left')::int, 70, 'the institute keeps its free certificates');

  -- Five separate mailboxes on that network are still checked, and told the 25 they can use.
  FOR n IN 1..4 LOOP
    b := t.person('box' || n || '@gmail.com');
    INSERT INTO public.signup_attempts (user_id, network_hash, created_at) VALUES (b, 'office', now() - make_interval(mins => 40 - n));
  END LOOP;
  org_b := t.org(b, 'Fourth Box'); PERFORM t.login(b);
  usage := public.get_certificate_usage(org_b);
  PERFORM t.is(usage->>'state', 'review', 'the fifth allowance on a network');
  PERFORM t.is((usage->>'free_limit')::int, 25, 'told the real limit');
  PERFORM t.is((usage->>'free_left')::int, 25, 'can use 25');

  -- Two institutes that both try it out as "Test" have nothing to do with each other.
  a := t.person('a@alphaclasses.in'); org := t.org(a, 'Test'); PERFORM t.login(a); PERFORM t.issue(org, 1);
  b := t.person('b@betaclasses.in'); org_b := t.org(b, 'Test Institute'); PERFORM t.login(b); PERFORM t.issue(org_b, 1);
  PERFORM t.is(public.certificate_credit_balance(org_b), 99, 'a placeholder name');
  PERFORM t.is(public.issuer_name_key('ABC Institute 1'), NULL::text, 'names nobody');
  PERFORM t.is(public.issuer_name_key('Newton Academy'), 'newtonacademy', 'a real name');

  -- A first certificate under another name does not hide the real one.
  a := t.person('kumar1@gmail.com'); org := t.org(a, 'My Organization'); PERFORM t.login(a);
  PERFORM t.issue(org, 1, 'Rehearsal'); PERFORM t.issue(org, 99, 'Kumar Classes Zedpur');
  b := t.person('kumar2@gmail.com'); org_b := t.org(b, 'My Organization'); PERFORM t.login(b);
  PERFORM t.is(public.get_certificate_usage(org_b, 'Kumar Classes Zedpur')->>'state', 'review', 'same issuer behind another first name');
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
  PERFORM t.fails('SELECT * FROM public.free_allowance_issuers', '42501');
  PERFORM t.fails('UPDATE public.certificate_credit_accounts SET balance = 999', '42501');
  PERFORM t.fails(format('SELECT public.charge_certificates(%L, 1, ''issue'')', org), '42501');
  PERFORM t.fails(format('SELECT * FROM public.free_allowance_state(%L)', victim), '42501');
  EXECUTE 'RESET ROLE';
END $$;
ROLLBACK;
