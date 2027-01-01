BEGIN;
DO $$
DECLARE text_ text;
BEGIN
  FOREACH text_ IN ARRAY ARRAY['100% job guarantee', 'Guaranteed placement', 'Pakki naukri', 'Get degree without exam', 'Earn referral income', 'Cures diabetes', 'Verified by Qertiva', 'Hello {name}', 'Double your money'] LOOP
    PERFORM t.is(public.offer_problem(text_) IS NOT NULL, true, text_);
  END LOOP;
  FOREACH text_ IN ARRAY ARRAY['Advanced Tally with GST', 'Free demo class on Sunday', 'Scholarship test for Class 10', 'Placement support for 6 months', 'अगला बैच सोमवार से', 'Python course, fee ₹4,999'] LOOP
    PERFORM t.is(public.offer_problem(text_), NULL::text, text_);
  END LOOP;
END $$;

-- F2. Qertiva's card: Free and Starter only, sign-ups traced to the certificate, and totals for the issuer that point to nobody.
DO $$
DECLARE a uuid := t.person('o@intro.in'); other uuid := t.person('p@intro.in'); org uuid; batch uuid; c uuid[]; plan_ text; n integer; got jsonb; joined uuid;
BEGIN
  org := t.org(a, 'Introduction Institute'); PERFORM t.org(other, 'Someone Else'); PERFORM t.login(a); batch := t.issue(org, 3); SELECT array_agg(id ORDER BY serial_number) INTO c FROM public.certificates WHERE batch_id = batch;
  PERFORM public.log_scan_offer(c[1], 'shown'); PERFORM t.is(public.get_introductions(org), '{"shown": 0, "joined": null, "pressed": 0}'::jsonb, 'nothing is counted while it is switched off');
  UPDATE public.feature_switches SET enabled = true WHERE name = 'scan_offers';
  FOREACH plan_ IN ARRAY ARRAY['free', 'starter', 'growth', 'institute', 'enterprise'] LOOP
    IF plan_ <> 'free' THEN INSERT INTO public.account_plans (account_id, plan) VALUES (a, plan_) ON CONFLICT (account_id) DO UPDATE SET plan = plan_; END IF;
    PERFORM t.is(public.get_scan_offer(c[1]), jsonb_build_object('type', 'introduction', 'branded', plan_ IN ('free', 'starter')), plan_ || ': the card, or the plain line');
  END LOOP;
  DELETE FROM public.account_plans WHERE account_id = a;

  PERFORM public.log_scan_offer(c[1], 'shown'); PERFORM public.log_scan_offer(c[1], 'pressed'); PERFORM public.log_scan_offer(c[2], 'shown'); PERFORM public.log_scan_offer(c[2], 'hidden');
  PERFORM t.is(public.get_introductions(org), '{"shown": 2, "joined": null, "pressed": 1}'::jsonb, 'seen and pressed');
  FOR n IN 1..5 LOOP
    joined := t.person('visitor' || n || '@intro.in');
    -- The third has not confirmed the address yet. The fifth came from an advert that borrowed the certificate's id.
    UPDATE auth.users SET email_confirmed_at = CASE WHEN n <> 3 THEN now() END, raw_user_meta_data = jsonb_build_object('full_name', 'Visitor ' || n, 'utm_source', CASE n WHEN 5 THEN 'advert' ELSE 'certificate' END, 'utm_campaign', c[1 + n % 2]) WHERE id = joined;
    PERFORM t.is(public.get_introductions(org)->>'joined', CASE WHEN n >= 4 THEN '3' END, 'joined after ' || n);
  END LOOP;
  got := public.get_introductions(org); PERFORM t.is(got, '{"shown": 2, "joined": 3, "pressed": 1}'::jsonb, 'three totals and nothing else');
  PERFORM t.login(other); PERFORM t.fails(format('SELECT public.get_introductions(%L)', org), '42501'); PERFORM t.login(a);

  INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'institute');
  PERFORM t.is(public.get_certificate_journey(org)->'introductions', got, 'the full report says the same');
  PERFORM t.is(public.get_certificate_journey(org, batch)->'introductions'->>'joined', NULL::text, 'not for one batch'); PERFORM t.is(public.get_certificate_journey(org, NULL, 'Tally')->'introductions'->>'joined', NULL::text, 'nor one course');
  PERFORM t.is(public.get_certificate_journey(org, NULL, NULL, NULL, current_date - 1)->'introductions'->>'joined', NULL::text, 'nor some dates');
  UPDATE public.feature_switches SET enabled = false WHERE name = 'scan_offers';
  DELETE FROM public.account_plans WHERE account_id = a;
END $$;
SET LOCAL ROLE anon;
SELECT t.fails('SELECT public.get_introductions(gen_random_uuid())', '42501'), t.fails('SELECT public.introduction_counts(gen_random_uuid())', '42501');
RESET ROLE;

DO $$
DECLARE a uuid := t.person('o@offers.in'); s uuid := t.person('s@support.in'); org uuid; b1 uuid; b2 uuid; c1 uuid; c2 uuid; offer uuid; wide uuid; course uuid; renew uuid; extra uuid; shown jsonb; lead uuid; n integer;
  base jsonb := '{"kind":"course","headline":"Advanced Tally","action":"form"}';
BEGIN
  org := t.org(a, 'Offer Institute'); INSERT INTO public.support_staff (user_id) VALUES (s);
  PERFORM t.login(a); b1 := t.issue(org, 2); b2 := t.issue(org, 1);
  SELECT id INTO c1 FROM public.certificates WHERE batch_id = b1 AND recipient_name = 'Person 1'; SELECT id INTO c2 FROM public.certificates WHERE batch_id = b2;

  -- Off means off, for everyone.
  PERFORM t.is(public.get_scan_offer(c1), NULL::jsonb, 'nothing is shown'); PERFORM t.fails(format('SELECT public.save_scan_offer(%L, %L)', org, base), 'PT403');
  UPDATE public.feature_switches SET enabled = true WHERE name = 'scan_offers';
  -- Free: Qertiva's card, and no offers of one's own.
  PERFORM t.is(public.get_scan_offer(c1)::text, '{"type": "introduction", "branded": true}', 'free shows the introduction');
  PERFORM t.fails(format('SELECT public.save_scan_offer(%L, %L)', org, base), 'PT403');
  INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'growth');
  PERFORM t.is(public.get_scan_offer(c1)->>'branded', 'false', 'Growth shows a line without our name');
  UPDATE public.organizations SET hide_introduction = true WHERE id = org; PERFORM t.is(public.get_scan_offer(c1), NULL::jsonb, 'or nothing');

  -- What an offer may contain.
  PERFORM t.fails(format('SELECT public.save_scan_offer(%L, %L)', org, base || '{"headline":"Guaranteed job"}'), 'PT400');
  PERFORM t.fails(format('SELECT public.save_scan_offer(%L, %L)', org, base || '{"action":"link","url":"http://x.in"}'), 'PT400');
  PERFORM t.fails(format('SELECT public.save_scan_offer(%L, %L)', org, base || '{"action":"link","url":"https://10.0.0.1/a"}'), 'PT400');
  PERFORM t.fails(format('SELECT public.save_scan_offer(%L, %L)', org, base || jsonb_build_object('headline', repeat('x', 61))), '23514');
  PERFORM t.fails(format('SELECT public.save_scan_offer(%L, %L)', org, base || jsonb_build_object('batch_id', gen_random_uuid())), 'PT400');
  wide := public.save_scan_offer(org, base || '{"status":"live","published_at":"2020-01-01"}');
  PERFORM t.is((SELECT status || coalesce(published_at::text, '') FROM public.scan_offers WHERE id = wide), 'draft', 'the status cannot be set from outside');

  offer := public.save_scan_offer(org, base || '{"action":"whatsapp","phone":"+91 98765 43210"}');
  PERFORM t.is((SELECT phone FROM public.scan_offers WHERE id = offer), '919876543210', 'an offer to chat, with digits only'); DELETE FROM public.scan_offers WHERE id = offer;
  PERFORM t.fails(format('SELECT public.save_scan_offer(%L, %L)', org, base || '{"action":"call","phone":"12"}'), 'PT400');

  -- The first offer waits for a person. The owner cannot approve it.
  PERFORM t.is(public.set_scan_offer_status(wide, true), 'review', 'first offer is checked');
  PERFORM t.is(public.get_scan_offer(c1), NULL::jsonb, 'not shown while it is checked');
  PERFORM t.fails(format('SELECT public.support_decide_offer(%L, true, ''Looks fine'')', wide), '42501');
  PERFORM t.login(s); PERFORM t.is(jsonb_array_length(public.support_offer_queue()), 1, 'in the queue'); PERFORM public.support_decide_offer(wide, true, 'Looks fine'); PERFORM t.login(a);
  shown := public.get_scan_offer(c1); PERFORM t.is(shown->>'issuer', 'Offer Institute', 'from the issuer'); PERFORM t.is(shown->>'headline', 'Advanced Tally', 'headline');
  PERFORM public.save_scan_offer(org, '{"headline":"Something else"}', wide);
  PERFORM t.is((SELECT status FROM public.scan_offers WHERE id = wide), 'review', 'new words are checked again');
  UPDATE public.scan_offers SET status = 'live', published_at = now() - interval '8 days', headline = 'Advanced Tally' WHERE id = wide;

  -- Batch before course before everyone, and three at most on Growth.
  course := public.save_scan_offer(org, base || '{"headline":"For Tally students","course":"tally"}'); PERFORM t.is(public.set_scan_offer_status(course, true), 'live', 'a known issuer publishes at once');
  offer := public.save_scan_offer(org, base || jsonb_build_object('headline', 'For this batch', 'batch_id', b1)); PERFORM public.set_scan_offer_status(offer, true);
  PERFORM t.is(public.get_scan_offer(c1)->>'headline', 'For this batch', 'batch first'); PERFORM t.is(public.get_scan_offer(c2)->>'headline', 'For Tally students', 'then course');
  extra := public.save_scan_offer(org, base); PERFORM t.fails(format('SELECT public.set_scan_offer_status(%L, true)', extra), 'PT403');
  PERFORM public.set_scan_offer_status(course, false); PERFORM t.is(public.get_scan_offer(c2)->>'headline', 'Advanced Tally', 'then everyone');
  UPDATE public.scan_offers SET shows_until = now() - interval '1 minute', shows_from = now() - interval '1 day' WHERE id = offer;
  PERFORM t.is(public.get_scan_offer(c1)->>'headline', 'Advanced Tally', 'an ended offer is not shown');

  -- Renewal only after the end date; other offers only before it. Nothing on a revoked certificate.
  renew := public.save_scan_offer(org, base || '{"kind":"renewal","headline":"Renew your certificate"}'); PERFORM public.set_scan_offer_status(renew, true);
  PERFORM t.is(public.get_scan_offer(c2)->>'kind', 'course', 'no renewal on a valid certificate');
  UPDATE public.certificates SET valid_until = now() - interval '1 day' WHERE id = c2;
  PERFORM t.is(public.get_scan_offer(c2)->>'kind', 'renewal', 'renewal after the end date');
  UPDATE public.certificates SET status = 'revoked' WHERE id = c2; PERFORM t.is(public.get_scan_offer(c2), NULL::jsonb, 'nothing when revoked');

  -- Enquiries: consent, a real number, no repeats, limits, and doubtful ones are kept.
  PERFORM t.fails(format('SELECT public.submit_scan_lead(%L, %L, ''Ravi'', ''9876501234'', '''')', c1, wide), 'PT400');
  PERFORM t.fails(format('SELECT public.submit_scan_lead(%L, %L, ''Ravi'', ''123'', ''I agree, Offer Institute'')', c1, wide), 'PT400');
  PERFORM t.fails(format('SELECT public.submit_scan_lead(%L, %L, ''Ravi'', ''9876501234'', ''I agree, Offer Institute'')', c1, renew), 'PT409');
  PERFORM set_config('request.headers', '{"cf-connecting-ip":"198.51.100.20"}', true);
  EXECUTE 'SET LOCAL ROLE anon';
  PERFORM public.submit_scan_lead(c1, wide, 'Ravi  Kumar', '+91 98765 01234', 'I agree that Offer Institute may contact me about this');
  PERFORM public.submit_scan_lead(c1, wide, 'Ravi Kumar', '9876501234', 'I agree, Offer Institute'); PERFORM public.submit_scan_lead(c1, wide, 'Robot', '9876501299', 'I agree, Offer Institute', 'http://spam');
  PERFORM public.submit_scan_lead(c1, wide, 'Zed', '9999999999', 'I agree, Offer Institute');
  PERFORM public.log_scan_offer(c1, 'shown', wide); PERFORM public.log_scan_offer(c1, 'pressed', wide); PERFORM public.log_scan_offer(c1, 'shown', renew); PERFORM public.log_scan_offer(c1, 'published', wide);
  EXECUTE 'RESET ROLE';
  PERFORM t.is((SELECT string_agg(l.name || ':' || l.doubtful, ',' ORDER BY l.name) FROM public.list_scan_leads(org) AS l), 'Ravi Kumar:false,Zed:true', 'two enquiries, one doubtful');
  PERFORM t.is((SELECT count(*)::int FROM public.issuer_emails WHERE kind = 'lead' AND data::text !~ 'Ravi|98765'), 2, 'the issuer is told, without the person''s details');
  PERFORM t.is((SELECT string_agg(e.event, ',' ORDER BY e.id) FROM public.scan_offer_events AS e WHERE e.certificate_id = c1), 'shown,pressed', 'only what was really shown');
  FOR n IN 1..3 LOOP PERFORM public.submit_scan_lead(c1, wide, 'P' || n, '987650200' || n, 'I agree, Offer Institute'); END LOOP;
  PERFORM t.fails(format('SELECT public.submit_scan_lead(%L, %L, ''Six'', ''9876502009'', ''I agree, Offer Institute'')', c1, wide), 'PT429');
  SELECT id INTO lead FROM public.scan_leads WHERE name = 'Ravi Kumar';
  PERFORM public.set_scan_lead_status(lead, 'contacted'); PERFORM public.set_scan_lead_status(lead, 'contacted'); PERFORM public.set_scan_lead_status(lead, 'admitted');
  PERFORM t.is((SELECT string_agg(h->>'status', ',') FROM public.list_scan_leads(org, NULL, 'admitted') AS l, jsonb_array_elements(l.history) AS h), 'new,contacted,admitted', 'history');
  UPDATE public.scan_leads SET created_at = now() - interval '25 months' WHERE id = lead; PERFORM t.is(public.clear_old_leads(), 1, 'cleared after 24 months');
  PERFORM t.is((SELECT name || phone || status FROM public.scan_leads WHERE id = lead), 'RemovedRemovedadmitted', 'the count stays');

  -- Reported, removed, appealed. The third removal ends offers, and verification still works.
  PERFORM public.report_scan_offer(c1, wide, 'false_promise', 'Not true'); PERFORM public.report_scan_offer(c1, wide, 'other');
  PERFORM t.is((SELECT count(*)::int FROM public.scan_offer_reports), 1, 'one person counts once');
  PERFORM t.login(s); PERFORM public.support_decide_offer(wide, false, 'Promise not supported'); PERFORM t.login(a);
  PERFORM t.is((SELECT count(*)::int FROM public.issuer_emails WHERE kind = 'offer_removed'), 1, 'the issuer is told why');
  PERFORM t.fails(format('SELECT public.set_scan_offer_status(%L, true)', wide), 'PT409'); PERFORM t.fails(format('SELECT public.save_scan_offer(%L, ''{"headline":"New"}'', %L)', org, wide), 'PT409');
  PERFORM public.appeal_scan_offer(wide, 'We have proof'); PERFORM t.fails(format('SELECT public.appeal_scan_offer(%L, ''Again'')', wide), 'PT409');
  PERFORM t.login(s); PERFORM public.support_decide_offer(wide, true, 'Proof seen'); PERFORM t.is((SELECT status FROM public.scan_offers WHERE id = wide), 'live', 'back');
  PERFORM public.support_decide_offer(wide, false, 'One'); PERFORM public.support_decide_offer(renew, false, 'Two'); PERFORM public.support_decide_offer(course, false, 'Three'); PERFORM t.login(a);
  PERFORM t.is(public.scan_offer_limit(org), 0, 'offers ended'); PERFORM t.is((SELECT count(*)::int FROM public.get_certificate_verification_page((SELECT verification_token FROM public.certificates WHERE id = c1))), 1, 'verification still works');
  PERFORM t.fails(format('SELECT public.support_unblock_offers(%L, ''Please'')', org), '42501');
END $$;

-- The slot on the verification page, for each state of a certificate and each plan: an offer only while it is active, a renewal once it has ended, and nothing else.
DO $$
DECLARE plan_ text; state_ text; a uuid; org uuid; c uuid; got jsonb; own boolean;
BEGIN
  UPDATE public.feature_switches SET enabled = true WHERE name = 'end_date_reminders';
  FOREACH plan_ IN ARRAY ARRAY['free', 'starter', 'growth', 'institute'] LOOP
    a := t.person(plan_ || '@slot.in'); org := t.org(a, 'Slot ' || plan_);
    IF plan_ <> 'free' THEN INSERT INTO public.account_plans (account_id, plan) VALUES (a, plan_); END IF;
    PERFORM t.login(a); PERFORM t.issue(org, 4);
    FOREACH own IN ARRAY ARRAY[false, true] LOOP
      IF own THEN INSERT INTO public.scan_offers (organization_id, kind, headline, action, status, published_at) VALUES (org, 'course', 'Next course', 'form', 'live', now()); END IF;
      FOREACH state_ IN ARRAY ARRAY['active', 'ended', 'revoked', 'reissued'] LOOP
        SELECT x.id INTO c FROM public.certificates AS x WHERE x.organization_id = org AND x.recipient_name = 'Person ' || array_position(ARRAY['active', 'ended', 'revoked', 'reissued'], state_);
        IF state_ = 'ended' THEN UPDATE public.certificates SET valid_until = now() - interval '1 day' WHERE id = c; ELSIF state_ <> 'active' THEN UPDATE public.certificates SET status = state_ WHERE id = c; END IF;
        got := public.get_scan_offer(c);
        PERFORM t.is(CASE WHEN got IS NULL THEN 'nothing' WHEN got->>'type' = 'offer' THEN 'offer' WHEN (got->>'branded')::boolean THEN 'from Qertiva' ELSE 'plain line' END,
          CASE WHEN state_ <> 'active' THEN 'nothing' WHEN own AND plan_ IN ('growth', 'institute') THEN 'offer' WHEN plan_ IN ('free', 'starter') THEN 'from Qertiva' ELSE 'plain line' END, concat_ws(', ', plan_, state_, CASE WHEN own THEN 'with an offer' END));
        PERFORM t.is(public.can_request_renewal(c), state_ = 'ended', plan_ || ', renewal when ' || state_);
      END LOOP;
    END LOOP;
  END LOOP;
  PERFORM t.is(public.get_scan_offer(gen_random_uuid()), NULL::jsonb, 'an unknown certificate');
  UPDATE public.feature_switches SET enabled = false WHERE name IN ('scan_offers', 'end_date_reminders');
  PERFORM t.is((SELECT count(*)::int FROM public.certificates AS x WHERE public.get_scan_offer(x.id) IS NOT NULL OR public.can_request_renewal(x.id)), 0, 'switched off, the slot is empty everywhere');
  UPDATE public.feature_switches SET enabled = true WHERE name = 'scan_offers';
END $$;

-- F3. Who gets an offer of their own. Before prices are on: Growth and above. After: each plan buys only its own price, and Free has none.
DO $$
DECLARE plan_ text; level_ text; days_ integer; a uuid; org uuid; c uuid; offer uuid; bought jsonb; seen jsonb; n integer := 0;
  base jsonb := '{"kind":"course","headline":"Next course","action":"form"}';
BEGIN
  FOREACH plan_ IN ARRAY ARRAY['free', 'starter', 'growth', 'institute', 'enterprise'] LOOP
    a := t.person(plan_ || '@gate.in'); org := t.org(a, 'Gate ' || plan_); PERFORM t.login(a); PERFORM t.issue(org, 1); SELECT id INTO c FROM public.certificates WHERE organization_id = org;
    IF plan_ <> 'free' THEN INSERT INTO public.account_plans (account_id, plan) VALUES (a, plan_); END IF;
    UPDATE public.feature_switches SET enabled = false WHERE name IN ('scan_offer_prices', 'scan_offer_trial');
    PERFORM t.is(public.scan_offer_limit(org), CASE plan_ WHEN 'growth' THEN 3 WHEN 'institute' THEN 1000 WHEN 'enterprise' THEN 1000 ELSE 0 END, plan_ || ': offers before prices are on');
    IF plan_ IN ('free', 'starter') THEN PERFORM t.fails(format('SELECT public.save_scan_offer(%L, %L)', org, base), 'PT403'); END IF;

    UPDATE public.feature_switches SET enabled = true WHERE name IN ('scan_offer_prices', 'scan_offer_trial');
    PERFORM t.is(public.scan_offer_limit(org), CASE plan_ WHEN 'enterprise' THEN 1000 ELSE 0 END, plan_ || ': nothing before it is bought');
    seen := public.list_scan_offers(org);
    PERFORM t.is((SELECT string_agg(concat_ws(' ', x->>'level', x->>'days', x->>'amount_paise'), ', ') FROM jsonb_array_elements(CASE WHEN jsonb_typeof(seen->'prices') = 'array' THEN seen->'prices' ELSE '[]' END) AS x),
      CASE plan_ WHEN 'starter' THEN 'starter 90 49900' WHEN 'growth' THEN 'growth 90 99900, growth 365 349900' WHEN 'institute' THEN 'institute 90 199900, institute 365 699900' END, plan_ || ': the prices it is shown');
    PERFORM t.is((seen->>'trial')::boolean, plan_ = 'growth', plan_ || ': the trial');
    IF plan_ NOT IN ('growth', 'institute') THEN PERFORM t.fails(format('SELECT public.start_offer_trial(%L)', org), 'PT403'); END IF;
    FOR level_, days_ IN SELECT p.level, p.days FROM public.scan_offer_prices AS p LOOP
      IF level_ <> plan_ THEN PERFORM t.fails(format('SELECT public.create_scan_offer_order(%L, %L, %s)', org, level_, days_), 'PT403'); END IF;
    END LOOP;
    CONTINUE WHEN plan_ IN ('free', 'enterprise');

    PERFORM t.fails(format('SELECT public.save_scan_offer(%L, %L)', org, base), 'PT403');
    n := n + 1; bought := public.create_scan_offer_order(org, plan_, 90); PERFORM public.link_scan_offer_order((bought->>'id')::uuid, 'order_gate' || n);
    PERFORM t.is(public.scan_offer_limit(org), 0, plan_ || ': an order that is not paid gives nothing');
    PERFORM public.settle_scan_offer_order('order_gate' || n, 'pay_gate' || n, (bought->>'amount_paise')::int);
    PERFORM t.is(public.scan_offer_limit(org), CASE plan_ WHEN 'starter' THEN 1 WHEN 'growth' THEN 3 ELSE 1000 END, plan_ || ': paid for');
    offer := public.save_scan_offer(org, base); UPDATE public.scan_offers SET status = 'live', published_at = now() - interval '8 days' WHERE id = offer;
    PERFORM t.is(public.get_scan_offer(c)->>'headline', 'Next course', plan_ || ': the offer is on the page');
    IF plan_ = 'starter' THEN PERFORM t.fails(format('SELECT public.set_scan_offer_status(%L, true)', public.save_scan_offer(org, base)), 'PT403'); END IF;
    UPDATE public.scan_offer_periods SET starts_at = now() - interval '91 days', ends_at = now() - interval '1 second' WHERE organization_id = org;
    PERFORM t.is(public.get_scan_offer(c)->>'branded', (plan_ = 'starter')::text, plan_ || ': when it ends, the page goes back');
  END LOOP;
  UPDATE public.feature_switches SET enabled = false WHERE name IN ('scan_offer_prices', 'scan_offer_trial');
END $$;

-- F3. Which certificates an offer reaches: all, one batch, one course or some dates, and never another institute's.
DO $$
DECLARE a uuid := t.person('a@target.in'); b uuid := t.person('b@target.in'); org uuid; other uuid; b1 uuid; b2 uuid; foreign_batch uuid; offer uuid; kind_ text; target record; today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  org := t.org(a, 'Target Institute'); other := t.org(b, 'Other Institute'); INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'growth'), (b, 'growth');
  PERFORM t.login(b); foreign_batch := t.issue(other, 1); PERFORM t.login(a); b1 := t.issue(org, 2); b2 := t.issue(org, 1);
  UPDATE public.certificates SET recipient_data = '{"Course Name":"  Python "}' WHERE batch_id = b1 AND recipient_name = 'Person 2';
  UPDATE public.certificates SET recipient_data = '{"Course Name":"python"}' WHERE batch_id = b2;
  UPDATE public.certificates SET recipient_data = '{"Course Name":"Python"}' WHERE batch_id = foreign_batch;
  PERFORM t.fails(format('SELECT public.save_scan_offer(%L, %L)', org, jsonb_build_object('kind', 'course', 'headline', 'X', 'action', 'form', 'batch_id', foreign_batch)), 'PT400');
  PERFORM t.fails(format('SELECT public.save_scan_offer(%L, %L)', other, '{"kind":"course","headline":"X","action":"form"}'), '42501');
  FOREACH kind_ IN ARRAY ARRAY['course', 'demo', 'webinar', 'scholarship', 'renewal'] LOOP
    UPDATE public.certificates SET valid_until = CASE WHEN kind_ = 'renewal' THEN now() - interval '1 day' END WHERE organization_id IN (org, other);
    FOR target IN SELECT * FROM (VALUES ('everyone', '{}'::jsonb, 3), ('first batch', jsonb_build_object('batch_id', b1), 2), ('second batch', jsonb_build_object('batch_id', b2), 1), ('course', '{"course":"Python"}', 2), ('another course', '{"course":"Java"}', 0),
        ('issued from today', jsonb_build_object('issued_from', today), 3), ('issued from tomorrow', jsonb_build_object('issued_from', today + 1), 0), ('issued until today', jsonb_build_object('issued_to', today), 3),
        ('issued until yesterday', jsonb_build_object('issued_to', today - 1), 0), ('later', '{"shows_from":"2099-01-01"}', 0)) AS v(name, rule, reached) LOOP
      offer := public.save_scan_offer(org, jsonb_build_object('kind', kind_, 'headline', 'Hello', 'action', 'form') || target.rule); UPDATE public.scan_offers SET status = 'live', published_at = now() WHERE id = offer;
      PERFORM t.is((SELECT count(*)::int FROM public.certificates AS c WHERE public.get_scan_offer(c.id)->>'id' = offer::text), target.reached, kind_ || ', ' || target.name);
      PERFORM t.is((SELECT count(*)::int FROM public.certificates AS c WHERE c.organization_id <> org AND public.get_scan_offer(c.id)->>'id' = offer::text), 0, kind_ || ', no other institute');
      DELETE FROM public.scan_offers WHERE id = offer;
    END LOOP;
  END LOOP;
END $$;

-- Prices and the trial, each behind its own switch.
DO $$
DECLARE a uuid := t.person('p@prices.in'); org uuid := t.org(a, 'Price Institute'); bought jsonb; until timestamptz;
BEGIN
  PERFORM t.login(a); INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'growth');
  PERFORM t.is(public.list_scan_offers(org)->>'prices', NULL::text, 'prices are not shown'); PERFORM t.fails(format('SELECT public.create_scan_offer_order(%L, ''growth'', 90)', org), 'PT403');
  PERFORM t.fails(format('SELECT public.start_offer_trial(%L)', org), 'PT403');
  UPDATE public.feature_switches SET enabled = true WHERE name IN ('scan_offer_prices', 'scan_offer_trial');
  PERFORM public.start_offer_trial(org); PERFORM t.is(public.scan_offer_limit(org), 3, 'the trial'); PERFORM t.fails(format('SELECT public.start_offer_trial(%L)', org), 'PT409');
  UPDATE public.scan_offer_periods SET starts_at = now() - interval '31 days', ends_at = now() - interval '1 day'; PERFORM t.is(public.scan_offer_limit(org), 0, 'the trial ends');
  PERFORM t.fails(format('SELECT public.create_scan_offer_order(%L, ''growth'', 30)', org), 'PT400');
  bought := public.create_scan_offer_order(org, 'growth', 90); PERFORM t.is((bought->>'amount_paise')::int, 99900, 'our price');
  PERFORM public.link_scan_offer_order((bought->>'id')::uuid, 'order_x');
  PERFORM t.fails('SELECT public.settle_scan_offer_order(''order_x'', ''pay_x'', 100)', 'PT409'); PERFORM t.is(public.settle_scan_offer_order('order_other', 'pay_x', 100), NULL::timestamptz, 'not ours');
  until := public.settle_scan_offer_order('order_x', 'pay_x', 99900); PERFORM t.is(public.settle_scan_offer_order('order_x', 'pay_x', 99900), until, 'settled once');
  PERFORM t.is(public.scan_offer_limit(org), 3, 'paid for'); PERFORM t.is((SELECT count(*)::int FROM public.scan_offer_periods WHERE organization_id = org AND source = 'paid'), 1, 'one period');
  bought := public.create_scan_offer_order(org, 'growth', 90); PERFORM public.link_scan_offer_order((bought->>'id')::uuid, 'order_y');
  PERFORM t.is(public.settle_scan_offer_order('order_y', 'pay_y', 99900), until + interval '90 days', 'renewing early adds to the end');
END $$;

DO $$
DECLARE a uuid := t.person('q@quiet.in'); org uuid := t.org(a, 'Quiet Institute');
BEGIN
  PERFORM t.login(t.person('r@else.in'));
  PERFORM t.is(public.list_scan_offers(org), NULL::jsonb, 'no offers for strangers'); PERFORM t.is((SELECT count(*)::int FROM public.list_scan_leads(org)), 0, 'no enquiries for strangers');
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM t.fails('SELECT * FROM public.scan_leads', '42501'); PERFORM t.fails('SELECT public.settle_scan_offer_order(''a'', ''b'', 1)', '42501'); PERFORM t.fails('SELECT public.find_scan_offer(gen_random_uuid())', '42501');
  EXECUTE 'RESET ROLE';
END $$;
ROLLBACK;
