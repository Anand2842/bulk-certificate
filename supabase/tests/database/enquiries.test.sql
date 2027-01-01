BEGIN;
UPDATE public.feature_switches SET enabled = true WHERE name = 'scan_offers';

-- F4. The agreement names the institute on the certificate, robots get nowhere, and the list, the file and the API hold the same enquiries.
DO $$
DECLARE a uuid := t.person('o@lead.in'); b uuid := t.person('b@lead.in'); org uuid := t.org(a, 'Lead Institute'); other uuid := t.org(b, 'Other Lead Institute'); batch uuid; c uuid[]; renamed uuid; offer uuid; n integer; key_ text; hash text; page jsonb; seen uuid[] := '{}'; after_ timestamptz; rows_ integer; refused text;
  base jsonb := '{"kind":"course","headline":"Advanced Tally","action":"form"}';
BEGIN
  INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'growth'); PERFORM t.login(a); batch := t.issue(org, 3); SELECT array_agg(id ORDER BY recipient_name) INTO c FROM public.certificates WHERE batch_id = batch;
  offer := public.save_scan_offer(org, base); UPDATE public.scan_offers SET status = 'live', published_at = now() WHERE id = offer;
  FOREACH refused IN ARRAY ARRAY['', ' ', 'I agree', 'I agree that Someone Else may contact me', 'I agree that lead institute may contact me', 'Lead Institute ' || repeat('x', 400)] LOOP
    PERFORM t.fails(format('SELECT public.submit_scan_lead(%L, %L, ''Ravi'', ''9876501234'', %L)', c[1], offer, refused), 'PT400');
  END LOOP;
  PERFORM t.fails(format('SELECT public.submit_scan_lead(%L, %L, ''Ravi'', ''9876501234'', NULL)', c[1], offer), 'PT400'); PERFORM t.is((SELECT count(*)::int FROM public.scan_leads WHERE organization_id = org), 0, 'nothing is kept without agreement');
  PERFORM public.submit_scan_lead(c[1], offer, 'Ravi', '9876501234', 'मैं सहमत हूँ कि Lead Institute इस बारे में मुझसे संपर्क कर सकता है'); PERFORM t.is((SELECT consent LIKE '%Lead Institute%' FROM public.scan_leads WHERE organization_id = org), true, 'the exact words are kept, in any language');
  -- A certificate can carry another name than the workspace. The name on the certificate is the one that counts.
  renamed := t.issue(org, 1, 'Evening Branch'); SELECT id INTO renamed FROM public.certificates WHERE batch_id = renamed; PERFORM t.fails(format('SELECT public.submit_scan_lead(%L, %L, ''Asha'', ''9876501235'', ''I agree that Lead Institute may contact me'')', renamed, offer), 'PT400');
  PERFORM public.submit_scan_lead(renamed, offer, 'Asha', '9876501235', 'I agree that Evening Branch may contact me');

  -- 200 an hour for one institute, from any number of visitors. Another institute is not affected.
  FOR n IN 1..198 LOOP PERFORM set_config('request.headers', format('{"cf-connecting-ip":"203.0.%s.%s"}', n / 250, n % 250), true); PERFORM public.submit_scan_lead(c[1 + n % 3], offer, 'P' || n, '98' || (70000000 + n * 7919), 'I agree, Lead Institute'); END LOOP;
  PERFORM t.fails(format('SELECT public.submit_scan_lead(%L, %L, ''Last'', ''9811112222'', ''I agree, Lead Institute'')', c[1], offer), 'PT429');
  PERFORM t.is((SELECT count(*)::int FROM public.scan_leads WHERE organization_id = org), 200, 'two hundred and no more'); PERFORM t.is((SELECT count(*)::int FROM public.issuer_emails WHERE organization_id = org AND kind = 'lead'), 20, 'twenty emails a day at most');
  PERFORM t.is((SELECT count(*)::int FROM public.issuer_emails WHERE organization_id = org AND data::text ~ 'Ravi|98765|P1'), 0, 'no person in an email'); PERFORM set_config('request.headers', '', true);
  PERFORM t.login(b); PERFORM t.is((SELECT count(*)::int FROM public.list_scan_leads(org)), 0, 'another institute sees none'); PERFORM t.fails(format('SELECT public.set_scan_lead_status(%L, ''contacted'')', (SELECT id FROM public.scan_leads WHERE organization_id = org LIMIT 1)), '42501'); PERFORM t.login(a);

  -- F7. 1,200 enquiries, many with one shared time, read page by page: every one once, and the same total everywhere.
  INSERT INTO public.scan_leads (organization_id, offer_id, certificate_id, name, phone, consent, status, created_at) SELECT org, CASE WHEN x % 10 > 0 THEN offer END, c[1], 'Q' || x, '919' || (100000000 + x), 'y', (ARRAY['new', 'contacted', 'admitted'])[1 + x % 3], now() - make_interval(days => 2, mins => x / 150) FROM generate_series(1, 1000) AS x;
  after_ := NULL; LOOP SELECT count(*), min(l.created_at), seen || coalesce(array_agg(l.id), '{}') INTO rows_, after_, seen FROM public.list_scan_leads(org, NULL, NULL, after_) AS l; EXIT WHEN rows_ < 500; END LOOP;
  PERFORM t.is(cardinality(seen), 1200, 'the file has every enquiry'); PERFORM t.is((SELECT count(DISTINCT x)::int FROM unnest(seen) AS x), 1200, 'each of them once');
  UPDATE public.feature_switches SET enabled = true WHERE name = 'connections'; key_ := public.add_api_key(org, 'CRM'); hash := encode(sha256(convert_to(key_, 'UTF8')), 'hex'); seen := '{}'; after_ := NULL;
  LOOP page := public.api_read(hash, 'leads', after_); EXIT WHEN page->'leads' = '[]'::jsonb; SELECT seen || array_agg((x->>'id')::uuid), max((x->>'created_at')::timestamptz) INTO seen, after_ FROM jsonb_array_elements(page->'leads') AS x; END LOOP;
  PERFORM t.is(cardinality(seen), 1200, 'so does the API'); PERFORM t.is((SELECT count(DISTINCT x)::int FROM unnest(seen) AS x), 1200, 'each of them once too'); PERFORM t.is(page->>'total', '1200', 'and it says how many there are');
  PERFORM t.is((SELECT count(*)::int FROM public.analytics_events WHERE organization_id = org AND event = 'funnel_lead'), 1200, 'the reports count the same'); PERFORM t.is((SELECT sum(v::int)::int FROM jsonb_each_text(public.get_offer_results(offer)->'statuses') AS s(k, v)), 1100, 'the offer has all but the renewals');
  PERFORM t.is((SELECT count(*)::int FROM public.list_scan_leads(org, NULL, 'admitted')), (SELECT count(*)::int FROM public.scan_leads WHERE organization_id = org AND status = 'admitted'), 'one status');
  UPDATE public.feature_switches SET enabled = false WHERE name = 'connections';
END $$;

-- F5. Trial, included time, payment and end, for each plan.
DO $$
DECLARE a uuid; org uuid; second uuid; c uuid; plan_ text; days_ integer; ends timestamptz; paid timestamptz; bought jsonb; seen jsonb; pack uuid;
BEGIN
  UPDATE public.feature_switches SET enabled = true WHERE name = 'scan_offer_trial'; UPDATE public.feature_switches SET enabled = false WHERE name = 'scan_offer_prices';
  a := t.person('early@free.in'); org := t.org(a, 'Early'); INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'growth'); PERFORM t.login(a);
  PERFORM t.fails(format('SELECT public.start_offer_trial(%L)', org), 'PT403'); PERFORM t.is(public.list_scan_offers(org)->>'trial', 'false', 'no trial while offers cost nothing');
  UPDATE public.feature_switches SET enabled = true WHERE name = 'scan_offer_prices';
  FOREACH plan_ IN ARRAY ARRAY['growth', 'institute'] LOOP
    -- The plan comes from a paid pack, as it does for a customer.
    days_ := CASE plan_ WHEN 'growth' THEN 30 ELSE 90 END; a := t.person(plan_ || '@free.in'); org := t.org(a, 'Free ' || plan_); PERFORM t.login(a); PERFORM t.issue(org, 1); SELECT id INTO c FROM public.certificates WHERE organization_id = org;
    PERFORM t.fails(format('SELECT public.start_offer_trial(%L)', org), 'PT403');
    INSERT INTO public.certificate_credit_orders (account_id, quantity, amount_paise, provider_order_id, provider_payment_id, paid_at) VALUES (a, CASE plan_ WHEN 'growth' THEN 500 ELSE 2000 END, 399900, 'order_pack' || plan_, 'pay_pack' || plan_, now()) RETURNING id INTO pack;
    seen := public.list_scan_offers(org); PERFORM t.is((seen->>'trial')::boolean, plan_ = 'growth', plan_ || ': trial'); PERFORM t.is((seen->>'included')::boolean, plan_ = 'institute', plan_ || ': included'); PERFORM t.is((seen->>'limit')::int, 0, plan_ || ': nothing runs until it is started');
    ends := public.start_offer_trial(org); PERFORM t.is(ends, now() + make_interval(days => days_), plan_ || ': free days'); PERFORM t.is(public.scan_offer_limit(org), CASE plan_ WHEN 'growth' THEN 3 ELSE 1000 END, plan_ || ': offers open');
    PERFORM t.fails(format('SELECT public.start_offer_trial(%L)', org), 'PT409'); second := t.org(a, 'Second workspace'); PERFORM t.fails(format('SELECT public.start_offer_trial(%L)', second), 'PT409');
    PERFORM t.is(public.list_scan_offers(second)->>CASE plan_ WHEN 'growth' THEN 'trial' ELSE 'included' END, 'false', plan_ || ': once for each account, not each workspace');
    DELETE FROM public.organizations WHERE id = second; second := t.org(a, 'Third'); PERFORM t.fails(format('SELECT public.start_offer_trial(%L)', second), 'PT409');
    -- Paying on the first day keeps every free day.
    bought := public.create_scan_offer_order(org, plan_, 90); PERFORM t.is((bought->>'amount_paise')::int, CASE plan_ WHEN 'growth' THEN 99900 ELSE 199900 END, plan_ || ': price'); PERFORM public.link_scan_offer_order((bought->>'id')::uuid, 'order_free' || plan_);
    paid := public.settle_scan_offer_order('order_free' || plan_, 'pay_free' || plan_, (bought->>'amount_paise')::int); PERFORM t.is(paid, ends + interval '90 days', plan_ || ': paid days follow the free ones'); PERFORM t.is(public.list_scan_offers(org)->'period'->>'source', 'paid', plan_ || ': shown as paid');
    -- A refunded pack takes its free time with it. Time that was paid for stays.
    INSERT INTO public.certificate_credit_refunds (order_id, quantity, amount_paise, reason, status) VALUES (pack, CASE plan_ WHEN 'growth' THEN 500 ELSE 2000 END, 399900, 'Changed their mind', 'processed');
    PERFORM t.is(public.organization_plan(org), 'free', plan_ || ': refunded'); PERFORM t.is(public.scan_offer_limit(org), 0, plan_ || ': free time ends with the pack'); PERFORM t.is((public.list_scan_offers(org)->'period'->>'ends_at')::timestamptz, paid, plan_ || ': paid time is still there');
    INSERT INTO public.account_plans (account_id, plan) VALUES (a, plan_);
    -- After the free time with nothing paid: the plain line on the page, never Qertiva's card, and the offer is kept.
    DELETE FROM public.scan_offer_periods WHERE organization_id = org AND source = 'paid'; INSERT INTO public.scan_offers (organization_id, kind, headline, action, status, published_at) VALUES (org, 'course', 'Mine', 'form', 'live', now());
    PERFORM t.is(public.get_scan_offer(c)->>'headline', 'Mine', plan_ || ': shown in free time'); UPDATE public.scan_offer_periods SET starts_at = now() - make_interval(days => days_), ends_at = now() WHERE organization_id = org;
    PERFORM t.is(public.get_scan_offer(c)::text, '{"type": "introduction", "branded": false}', plan_ || ': the plain line after it'); PERFORM t.is((SELECT status FROM public.scan_offers WHERE organization_id = org), 'live', plan_ || ': the offer is kept');
    PERFORM t.fails(format('SELECT public.start_offer_trial(%L)', org), 'PT409');
  END LOOP;
  PERFORM t.is((SELECT string_agg(concat_ws(' ', level, days, amount_paise), ', ' ORDER BY amount_paise) FROM public.scan_offer_prices), 'starter 90 49900, growth 90 99900, institute 90 199900, growth 365 349900, institute 365 699900', 'the approved prices');
  PERFORM t.is((SELECT string_agg(a_.name, ',') FROM pg_proc AS p, unnest(p.proargnames) AS a_(name) WHERE p.proname = 'create_scan_offer_order'), '_organization_id,_level,_days', 'there is no place for a code');
  -- What was paid, beside the enquiries that came in that time.
  INSERT INTO public.scan_leads (organization_id, offer_id, certificate_id, name, phone, consent, status, doubtful, created_at) SELECT org, CASE WHEN x < 9 THEN (SELECT id FROM public.scan_offers WHERE organization_id = org) END, c, 'x', '919876500000', 'y', CASE WHEN x < 3 THEN 'admitted' ELSE 'new' END, x = 5, CASE WHEN x = 8 THEN now() - interval '200 days' ELSE now() - interval '1 day' END FROM generate_series(1, 9) AS x;
  bought := public.create_scan_offer_order(org, 'institute', 90); PERFORM public.link_scan_offer_order((bought->>'id')::uuid, 'order_cost'); PERFORM public.settle_scan_offer_order('order_cost', 'pay_cost', 199900);
  seen := public.list_scan_offers(org)->'costs'; PERFORM t.is(jsonb_array_length(seen), 2, 'two periods'); UPDATE public.scan_offer_periods SET starts_at = now() - interval '2 days' WHERE organization_id = org AND source = 'paid';
  SELECT x INTO seen FROM jsonb_array_elements(public.list_scan_offers(org)->'costs') AS x WHERE x->>'source' = 'paid'; PERFORM t.is(concat_ws(' ', seen->>'paid_paise', seen->>'leads', seen->>'doubtful', seen->>'admitted'), '199900 7 1 2', 'the fee and its enquiries, without renewals or older ones');
  SELECT x INTO seen FROM jsonb_array_elements(public.list_scan_offers(org)->'costs') AS x WHERE x->>'source' = 'included'; PERFORM t.is(seen->>'paid_paise', '0', 'included time cost nothing');
  UPDATE public.feature_switches SET enabled = false WHERE name IN ('scan_offer_prices', 'scan_offer_trial');
END $$;

-- F6. A person reads the first offer, a removal works at once, an appeal is answered, and every version is kept.
DO $$
DECLARE a uuid := t.person('o@check.in'); s uuid := t.person('s@check.in'); org uuid := t.org(a, 'Check Institute'); c uuid; offer uuid; later uuid; read_at timestamptz; item jsonb; words_ text;
  base jsonb := '{"kind":"course","headline":"Advanced Tally","action":"form"}';
BEGIN
  INSERT INTO public.support_staff (user_id) VALUES (s); INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'growth'); PERFORM t.login(a); PERFORM t.issue(org, 1); SELECT id INTO c FROM public.certificates WHERE organization_id = org;
  FOREACH words_ IN ARRAY ARRAY['नौकरी की गारंटी', 'पक्की नौकरी'] LOOP PERFORM t.fails(format('SELECT public.save_scan_offer(%L, %L)', org, base || jsonb_build_object('headline_b', words_)), 'PT400'); END LOOP;
  PERFORM t.is(public.offer_problem('नौकरी की तैयारी'), NULL::text, 'an honest line in Hindi');
  offer := public.save_scan_offer(org, base); PERFORM t.is(public.set_scan_offer_status(offer, true), 'review', 'the first offer waits'); PERFORM t.is(public.get_scan_offer(c)->>'type', 'introduction', 'and is not on the page');
  PERFORM t.fails(format('SELECT public.support_offer_queue(%L)', org), '42501'); PERFORM t.fails(format('SELECT public.support_decide_offer(%L, true, ''Mine'')', offer), '42501');
  -- The words changed while support was reading the old ones.
  PERFORM t.login(s); SELECT x INTO item FROM jsonb_array_elements(public.support_offer_queue()) AS x WHERE x->>'id' = offer::text; read_at := (item->>'updated_at')::timestamptz - interval '1 second';
  PERFORM t.fails(format('SELECT public.support_decide_offer(%L, true, ''Fine'', %L)', offer, read_at), 'PT409'); PERFORM t.is((SELECT count(*)::int FROM public.support_actions WHERE organization_id = org), 0, 'a refused approval is not recorded as one');
  PERFORM public.support_decide_offer(offer, true, 'Fine', (item->>'updated_at')::timestamptz); PERFORM t.is(public.get_scan_offer(c)->>'headline', 'Advanced Tally', 'on the page once approved');
  PERFORM t.is((SELECT count(*)::int FROM public.issuer_emails WHERE organization_id = org AND kind = 'offer_approved'), 1, 'the issuer is told');
  -- Every part a visitor can read is checked again.
  PERFORM t.login(a); FOREACH words_ IN ARRAY ARRAY['{"fee":"Free"}', '{"city":"Pune"}', '{"line_b":"Weekend"}', '{"action_b":"link","url_b":"https://x.example.in/a"}', '{"action":"call","phone":"9876543210"}'] LOOP
    UPDATE public.scan_offers SET status = 'live' WHERE id = offer; PERFORM public.save_scan_offer(org, words_::jsonb, offer); PERFORM t.is((SELECT status FROM public.scan_offers WHERE id = offer), 'review', words_);
  END LOOP;
  UPDATE public.scan_offers SET status = 'live' WHERE id = offer; PERFORM public.save_scan_offer(org, '{"spend_paise":100,"shows_until":"2099-01-01"}', offer); PERFORM t.is((SELECT status FROM public.scan_offers WHERE id = offer), 'live', 'dates and cost are not words');
  -- Support can take down an offer that nobody reported.
  UPDATE public.scan_offers SET published_at = now() - interval '8 days' WHERE id = offer; later := public.save_scan_offer(org, base || '{"headline":"Later"}'); PERFORM t.is(public.set_scan_offer_status(later, true), 'live', 'a known issuer'); PERFORM t.is(public.get_scan_offer(c)->>'headline', 'Later', 'the newest');
  PERFORM t.login(s); PERFORM t.is((SELECT count(*)::int FROM jsonb_array_elements(public.support_offer_queue()) AS x WHERE x->>'organization_id' = org::text), 0, 'nothing waits'); PERFORM t.is(jsonb_array_length(public.support_offer_queue(org)), 2, 'but both can be opened');
  PERFORM public.support_decide_offer(later, false, 'A parent complained by phone'); PERFORM t.is(public.get_scan_offer(c)->>'headline', 'Advanced Tally', 'gone at once'); PERFORM t.login(a);
  PERFORM t.fails(format('SELECT public.submit_scan_lead(%L, %L, ''Ravi'', ''9876501234'', ''I agree, Check Institute'')', c, later), 'PT409');
  PERFORM public.appeal_scan_offer(later, 'We have the letter'); PERFORM t.login(s); SELECT x INTO item FROM jsonb_array_elements(public.support_offer_queue()) AS x WHERE x->>'id' = later::text; PERFORM t.is(item->>'appeal', 'We have the letter', 'the appeal is in the queue');
  PERFORM public.support_decide_offer(later, true, 'Letter seen'); PERFORM t.is((SELECT count(*)::int FROM public.issuer_emails WHERE organization_id = org AND kind = 'offer_approved'), 2, 'and its answer is sent');
  -- The record: who, which words, in order, and nobody can change it.
  SELECT x INTO item FROM jsonb_array_elements(public.support_offer_queue(org)) AS x WHERE x->>'id' = later::text;
  PERFORM t.is((SELECT string_agg(concat_ws(' ', h->>'status', split_part(h->>'who', '@', 1), h->>'reason'), ', ' ORDER BY n) FROM jsonb_array_elements(item->'history') WITH ORDINALITY AS x(h, n)), 'draft o, live o, removed s A parent complained by phone, removed o Asked for another look: We have the letter, live s', 'its history');
  PERFORM t.is((SELECT count(*)::int FROM public.scan_offer_history WHERE offer_id = offer AND words->>'fee' = 'Free' AND actor_id = a) > 0, true, 'with the words of the time');
  PERFORM t.is((SELECT string_agg(action || ': ' || reason, ', ') FROM public.support_actions WHERE organization_id = org AND detail->>'offer' = later::text AND action = 'remove_offer'), 'remove_offer: A parent complained by phone', 'support''s reason');
  PERFORM t.fails('UPDATE public.scan_offer_history SET status = ''x''', 'PT409'); PERFORM t.fails('DELETE FROM public.scan_offer_history', 'PT409');
  EXECUTE 'SET LOCAL ROLE authenticated'; PERFORM t.fails('SELECT * FROM public.scan_offer_history', '42501'); PERFORM t.fails('SELECT * FROM public.scan_offer_free_uses', '42501'); PERFORM t.fails(format('SELECT public.current_offer_periods(%L)', org), '42501'); EXECUTE 'RESET ROLE';
  EXECUTE 'SET LOCAL ROLE anon'; PERFORM t.fails(format('SELECT public.support_decide_offer(%L, true, ''x'')', offer), '42501'); PERFORM t.fails('SELECT public.support_offer_queue()', '42501'); EXECUTE 'RESET ROLE';
END $$;

-- F7. Half see each version, each with its own button, and the count is fair.
DO $$
DECLARE a uuid := t.person('o@split.in'); org uuid := t.org(a, 'Split Institute'); batch uuid; offer uuid; got jsonb; n_a integer; cert_a uuid; cert_b uuid; shown jsonb;
BEGIN
  INSERT INTO public.account_plans (account_id, plan) VALUES (a, 'institute'); INSERT INTO public.certificate_credit_accounts (account_id, balance) VALUES (a, 3000); PERFORM t.login(a); batch := t.issue(org, 2000);
  offer := public.save_scan_offer(org, '{"kind":"course","headline":"Advanced Tally","line":"Weekends","action":"form"}'); UPDATE public.scan_offers SET status = 'live', published_at = now() - interval '8 days' WHERE id = offer;
  PERFORM t.fails(format('SELECT public.save_scan_offer(%L, ''{"action_b":"whatsapp"}'', %L)', org, offer), 'PT400'); PERFORM t.fails(format('SELECT public.save_scan_offer(%L, ''{"action_b":"link","url_b":"http://x.in"}'', %L)', org, offer), 'PT400');
  PERFORM t.is((SELECT count(*)::int FROM public.certificates AS x WHERE x.batch_id = batch AND public.get_scan_offer(x.id)->>'variant' = 'b'), 0, 'one version, no split'); PERFORM t.is(public.get_offer_results(offer)->>'compares', 'false', 'nothing to compare');
  PERFORM public.save_scan_offer(org, '{"line_b":"Every evening"}', offer); PERFORM t.is((SELECT count(*) > 0 FROM public.certificates AS x WHERE x.batch_id = batch AND public.get_scan_offer(x.id)->>'line' = 'Every evening'), true, 'a second line alone is enough');
  PERFORM public.save_scan_offer(org, '{"line_b":"","headline_b":"Tally with GST","action_b":"whatsapp","phone_b":"+91 98765 43210"}', offer);
  SELECT count(*) FILTER (WHERE v = 'a'), (array_agg(id) FILTER (WHERE v = 'a'))[1], (array_agg(id) FILTER (WHERE v = 'b'))[1] INTO n_a, cert_a, cert_b FROM (SELECT x.id, public.get_scan_offer(x.id)->>'variant' AS v FROM public.certificates AS x WHERE x.batch_id = batch) AS s;
  PERFORM t.is(n_a BETWEEN 880 AND 1120, true, 'about half each: ' || n_a);
  shown := public.get_scan_offer(cert_a); PERFORM t.is(concat_ws('|', shown->>'headline', shown->>'line', shown->>'action', coalesce(shown->>'phone', '-')), 'Advanced Tally|Weekends|form|-', 'the first version');
  shown := public.get_scan_offer(cert_b); PERFORM t.is(concat_ws('|', shown->>'headline', shown->>'line', shown->>'action', coalesce(shown->>'phone', '-')), 'Tally with GST|Weekends|whatsapp|919876543210', 'the second, with its own button'); PERFORM t.is(public.get_scan_offer(cert_b), shown, 'the same one every time');
  PERFORM public.submit_scan_lead(cert_a, offer, 'Ravi', '9876501234', 'I agree, Split Institute'); PERFORM t.fails(format('SELECT public.submit_scan_lead(%L, %L, ''Ravi'', ''9876501239'', ''I agree, Split Institute'')', cert_b, offer), 'PT409'); -- that side has no form

  -- A form against a chat is judged by presses, because nobody can count the chats.
  INSERT INTO public.scan_offer_events (organization_id, offer_id, certificate_id, event, variant) SELECT org, offer, x.id, 'shown', public.get_scan_offer(x.id)->>'variant' FROM public.certificates AS x WHERE x.batch_id = batch;
  got := public.get_offer_results(offer); PERFORM t.is(got->>'judged', 'pressed', 'judged by presses'); PERFORM t.is((got->'sides'->'a'->>'shown')::int, n_a, 'the first side'); PERFORM t.is((got->'sides'->'b'->>'shown')::int, 2000 - n_a, 'the second side'); PERFORM t.is(got->>'enough', 'false', 'too early to say');
  INSERT INTO public.scan_offer_events (organization_id, offer_id, certificate_id, event, variant) SELECT org, offer, e.certificate_id, 'pressed', e.variant FROM (SELECT *, row_number() OVER (PARTITION BY variant ORDER BY certificate_id) AS r FROM public.scan_offer_events WHERE offer_id = offer) AS e WHERE e.r <= CASE e.variant WHEN 'a' THEN 30 ELSE 35 END;
  got := public.get_offer_results(offer); PERFORM t.is(got->>'enough', 'true', 'enough to look at'); PERFORM t.is(got->>'winner', NULL::text, 'a small lead is not a win');
  INSERT INTO public.scan_offer_events (organization_id, offer_id, certificate_id, event, variant) SELECT org, offer, e.certificate_id, 'pressed', 'b' FROM (SELECT certificate_id, row_number() OVER (ORDER BY certificate_id) AS r FROM public.scan_offer_events WHERE offer_id = offer AND variant = 'b' AND event = 'shown') AS e WHERE e.r <= 90;
  got := public.get_offer_results(offer); PERFORM t.is(got->>'winner', 'b', 'a clear one is'); PERFORM t.is(got->'sides'->'b'->>'pressed', '90', 'one certificate counts once'); PERFORM t.is(got->'sides'->'a'->>'leads', '1', 'enquiries of the first side');
  -- New words start the count again. A date or a cost does not.
  PERFORM public.save_scan_offer(org, '{"spend_paise":500}', offer); PERFORM t.is(public.get_offer_results(offer)->>'winner', 'b', 'the cost changes nothing');
  ALTER TABLE public.scan_offer_events DISABLE TRIGGER keep_events; UPDATE public.scan_offer_events SET created_at = now() - interval '1 day' WHERE offer_id = offer; ALTER TABLE public.scan_offer_events ENABLE TRIGGER keep_events;
  PERFORM public.save_scan_offer(org, '{"headline_b":"GST with Tally"}', offer); got := public.get_offer_results(offer); PERFORM t.is(got->>'winner', NULL::text, 'no winner from other words'); PERFORM t.is(got->'sides'->'b'->>'shown', '0', 'counted from now');
  PERFORM t.is((SELECT string_agg(l.headline || ' ' || l.variant, ',') FROM public.list_scan_leads(org) AS l), 'Advanced Tally a', 'each enquiry names the version it answered');
END $$;
ROLLBACK;
