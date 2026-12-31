BEGIN;
DO $$
DECLARE a uuid := t.person('a@codes.in'); b uuid := t.person('b@codes.in'); c uuid := t.person('c@codes.in'); staff uuid := t.person('help@codes.in');
  org uuid; other uuid; before integer; soon timestamptz := now() + interval '1 day';
  save text := 'SELECT public.support_save_free_credit_code(%L, %s, %s, %L, %L, ''Testing codes'')';
BEGIN
  INSERT INTO public.support_staff (user_id) VALUES (staff);
  org := t.org(a, 'Code Academy'); other := t.org(b, 'Other Academy');

  -- Only support makes codes.
  PERFORM t.login(a); PERFORM t.fails(format(save, 'T-GROW', 500, 2, soon, true), '42501 PT403 PT404');
  PERFORM t.fails('SELECT * FROM public.support_free_credit_codes()', '42501 PT403 PT404');
  PERFORM t.login(staff); EXECUTE format(save, ' t-grow ', 500, 2, soon, true); EXECUTE format(save, 'T-INST', 2000, 1, soon, true); EXECUTE format(save, 'T-OLD', 100, 5, now() - interval '1 minute', true);
  PERFORM t.fails(format(save, 'T-GROW', 2000, 2, soon, true), 'PT409'); PERFORM t.fails(format(save, 'T-X', 300, 2, soon, true), 'PT400'); PERFORM t.fails(format(save, 'T-X', 500, 0, soon, true), 'PT400');
  INSERT INTO public.certificate_coupons (code, discount_percent, enabled) VALUES ('T-OFF', 10, true); PERFORM t.fails(format(save, 'T-OFF', 500, 2, soon, true), 'PT409');

  -- A code adds its credits and its plan, once for each account.
  PERFORM t.login(a); before := (public.get_certificate_usage(org)->>'paid_left')::int;
  PERFORM t.is(public.get_certificate_usage(org)->>'plan', 'free', 'starts on Free');
  PERFORM t.is(public.redeem_free_credit_code(' T-grow '), 500, 'credits given');
  PERFORM t.is((public.get_certificate_usage(org)->>'paid_left')::int, before + 500, 'balance'); PERFORM t.is(public.get_certificate_usage(org)->>'plan', 'growth', 'Growth');
  PERFORM t.fails('SELECT public.redeem_free_credit_code(''T-GROW'')', 'PT409'); PERFORM t.is((public.get_certificate_usage(org)->>'paid_left')::int, before + 500, 'not twice');
  PERFORM t.is(public.redeem_free_credit_code('T-INST'), 2000, 'a bigger pack'); PERFORM t.is(public.get_certificate_usage(org)->>'plan', 'institute', 'the largest pack decides');
  PERFORM t.is((SELECT sum(paid_change)::int FROM public.certificate_credit_entries WHERE account_id = a AND reason = 'free_code'), 2500, 'in the history');
  PERFORM t.is((SELECT count(*)::int FROM public.certificate_credit_orders WHERE account_id = a), 0, 'nothing looks like a payment');

  -- Unknown, ended, used up and switched off.
  PERFORM t.login(b); PERFORM t.is(public.redeem_free_credit_code('T-NOPE'), NULL::integer, 'unknown'); PERFORM t.is(public.redeem_free_credit_code(NULL), NULL::integer, 'empty');
  PERFORM t.fails('SELECT public.redeem_free_credit_code(''T-OLD'')', 'PT409'); PERFORM t.fails('SELECT public.redeem_free_credit_code(''T-INST'')', 'PT409');
  PERFORM t.is(public.get_certificate_usage(other)->>'plan', 'free', 'a refused code gives nothing');
  PERFORM t.login(staff); EXECUTE format(save, 'T-GROW', 500, 2, soon, false);
  PERFORM t.login(b); PERFORM t.fails('SELECT public.redeem_free_credit_code(''T-GROW'')', 'PT409');
  PERFORM t.login(staff); EXECUTE format(save, 'T-GROW', 500, 2, soon, true); PERFORM t.login(b); PERFORM t.is(public.redeem_free_credit_code('T-GROW'), 500, 'on again');
  PERFORM t.login(c); PERFORM t.fails('SELECT public.redeem_free_credit_code(''T-GROW'')', 'PT409');
  PERFORM t.login(staff); PERFORM t.is((SELECT used FROM public.support_free_credit_codes() WHERE code = 'T-GROW'), 2, 'uses counted');

  -- A plan set by support still comes first, and a purchase still counts.
  INSERT INTO public.account_plans (account_id, plan) VALUES (b, 'starter'); PERFORM t.is(public.organization_plan(other), 'starter', 'set by support'); DELETE FROM public.account_plans WHERE account_id = b;
  INSERT INTO public.certificate_credit_orders (account_id, quantity, amount_paise, provider_order_id, provider_payment_id, paid_at) VALUES (b, 2000, 599900, 'order_t', 'pay_t', now());
  PERFORM t.is(public.organization_plan(other), 'institute', 'bought more later');

  -- Nobody reads or writes the codes directly, and a visitor who is not signed in cannot use one.
  SET LOCAL ROLE authenticated; PERFORM t.fails('SELECT * FROM public.free_credit_codes', '42501'); PERFORM t.fails('SELECT * FROM public.free_credit_code_uses', '42501');
  SET LOCAL ROLE anon; PERFORM t.fails('SELECT public.redeem_free_credit_code(''T-GROW'')', '42501'); RESET ROLE;
END $$;
ROLLBACK;
