-- 1. Enquiries. The agreement must name the institute shown on the certificate, whatever the browser sends.
CREATE OR REPLACE FUNCTION public.add_scan_lead(_organization_id uuid, _offer_id uuid, _certificate_id uuid, _variant text, _about text, _name text, _phone text, _consent text, _website text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  source uuid := coalesce(_offer_id, _certificate_id);
  person text := nullif(btrim(regexp_replace(_name, '\s+', ' ', 'g')), '');
  number text := ltrim(public.whatsapp_number(_phone), '+');
  who text := public.visitor_key(source, NULL);
  issuer text := (SELECT b.org_name FROM public.get_org_branding_for_certificate(_certificate_id) AS b);
  lead uuid;
BEGIN
  IF person IS NULL OR char_length(person) > 100 OR person ~* '(://|www\.)' THEN RAISE EXCEPTION 'Enter your name' USING ERRCODE = 'PT400'; END IF;
  IF number IS NULL THEN RAISE EXCEPTION 'Enter a 10-digit mobile number' USING ERRCODE = 'PT400'; END IF;
  IF coalesce(strpos(_consent, issuer), 0) = 0 OR char_length(_consent) > 300 + char_length(issuer) THEN RAISE EXCEPTION 'Tick the box to agree first' USING ERRCODE = 'PT400'; END IF;
  IF nullif(_website, '') IS NOT NULL THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('scan_lead:' || source, 0));
  IF EXISTS (SELECT 1 FROM public.scan_leads AS l WHERE coalesce(l.offer_id, l.certificate_id) = source AND l.phone = number AND l.created_at > now() - interval '1 day') THEN RETURN; END IF; -- already sent
  IF (who IS NOT NULL AND (SELECT count(*) FROM public.scan_leads AS l WHERE coalesce(l.offer_id, l.certificate_id) = source AND l.visitor = who AND l.created_at > now() - interval '1 hour') >= 5)
    OR (SELECT count(*) FROM public.scan_leads AS l WHERE l.organization_id = _organization_id AND l.created_at > now() - interval '1 hour') >= 200 THEN
    RAISE EXCEPTION 'Too many enquiries from here. Try again in an hour.' USING ERRCODE = 'PT429';
  END IF;
  INSERT INTO public.scan_leads (organization_id, offer_id, certificate_id, name, phone, consent, variant, visitor, doubtful)
  VALUES (_organization_id, _offer_id, _certificate_id, person, number, btrim(_consent), _variant, who,
    -- Marked for the issuer to judge, never thrown away.
    right(number, 10) ~ '(\d)\1{6}|0123456|1234567|7654321|^[0-5]' OR EXISTS (SELECT 1 FROM public.scan_leads AS l WHERE l.phone = number AND lower(l.name) <> lower(person) AND l.created_at > now() - interval '7 days'))
  RETURNING id INTO lead;
  INSERT INTO public.scan_lead_changes (lead_id, status) VALUES (lead, 'new');
  IF coalesce((SELECT s.notify_leads FROM public.email_settings AS s WHERE s.organization_id = _organization_id), true)
    -- At most twenty emails a day. The rest are in the list.
    AND (SELECT count(*) FROM public.issuer_emails AS e WHERE e.organization_id = _organization_id AND e.kind = 'lead' AND e.created_at > now() - interval '1 day') < 20 THEN
    PERFORM public.queue_issuer_email(_organization_id, 'lead', 'lead:' || lead, jsonb_build_object('headline', _about));
  END IF;
END;
$$;

-- 2. Free time. Growth tries offers for 30 days and Institute's first 90 days are included, once for each account.
-- It is started with a button, so no day is lost before there is an offer to show.
ALTER TABLE public.scan_offer_periods DROP CONSTRAINT scan_offer_periods_source_check, ADD CONSTRAINT scan_offer_periods_source_check CHECK (source IN ('trial', 'included', 'paid', 'support'));
CREATE TABLE public.scan_offer_free_uses ( -- outlives the workspace, so a new workspace does not bring a new trial
  account_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('trial', 'included')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, source)
);
ALTER TABLE public.scan_offer_free_uses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.scan_offer_free_uses FROM PUBLIC, anon, authenticated, service_role;

-- Running or still to come. Free time lasts only while its plan does, so refunding the pack ends it. Paid time is always kept.
CREATE FUNCTION public.current_offer_periods(_organization_id uuid)
RETURNS SETOF public.scan_offer_periods LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.* FROM public.scan_offer_periods AS p CROSS JOIN (SELECT public.organization_plan(_organization_id) AS plan) AS w
  WHERE p.organization_id = _organization_id AND p.ends_at > now()
    AND CASE p.source WHEN 'trial' THEN w.plan IN ('growth', 'institute', 'enterprise') WHEN 'included' THEN w.plan IN ('institute', 'enterprise') ELSE true END;
$$;
CREATE OR REPLACE FUNCTION public.scan_offer_limit(_organization_id uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN NOT public.feature_on('scan_offers') OR (SELECT o.offers_blocked_at IS NOT NULL FROM public.organizations AS o WHERE o.id = _organization_id) THEN 0
    ELSE coalesce((SELECT max(CASE l.level WHEN 'starter' THEN 1 WHEN 'growth' THEN 3 WHEN 'institute' THEN 1000 WHEN 'enterprise' THEN 1000 ELSE 0 END)
      FROM (SELECT p.plan AS level FROM public.organization_plan(_organization_id) AS p(plan) WHERE p.plan = 'enterprise' OR (p.plan IN ('growth', 'institute') AND NOT public.feature_on('scan_offer_prices'))
        UNION ALL SELECT p.level FROM public.current_offer_periods(_organization_id) AS p WHERE now() >= p.starts_at) AS l), 0) END;
$$;
CREATE OR REPLACE FUNCTION public.start_offer_trial(_organization_id uuid)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  plan text;
  starts timestamptz;
  until timestamptz;
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  -- Before prices are on, these plans have offers anyway, and the free time would be wasted.
  PERFORM public.require_feature('scan_offers'); PERFORM public.require_feature('scan_offer_prices');
  plan := public.organization_plan(_organization_id);
  IF plan NOT IN ('growth', 'institute') THEN RAISE EXCEPTION 'The free trial comes with the Growth plan' USING ERRCODE = 'PT403'; END IF;
  IF plan = 'growth' THEN PERFORM public.require_feature('scan_offer_trial'); END IF;
  INSERT INTO public.scan_offer_free_uses (account_id, source) SELECT o.owner_id, CASE plan WHEN 'growth' THEN 'trial' ELSE 'included' END FROM public.organizations AS o WHERE o.id = _organization_id
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RAISE EXCEPTION 'Your free time has already been used' USING ERRCODE = 'PT409'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('scan_offer_periods:' || _organization_id, 0));
  SELECT coalesce(max(p.ends_at), now()) INTO starts FROM public.current_offer_periods(_organization_id) AS p WHERE p.level = plan;
  INSERT INTO public.scan_offer_periods (organization_id, source, level, starts_at, ends_at)
  VALUES (_organization_id, CASE plan WHEN 'growth' THEN 'trial' ELSE 'included' END, plan, starts, starts + CASE plan WHEN 'growth' THEN interval '30 days' ELSE interval '90 days' END) RETURNING ends_at INTO until;
  RETURN until;
END;
$$;
-- As before, and paying during free time adds to its end too.
CREATE OR REPLACE FUNCTION public.settle_scan_offer_order(_provider_order_id text, _provider_payment_id text, _amount_paise integer)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  bought public.scan_offer_orders;
  starts timestamptz;
BEGIN
  SELECT * INTO bought FROM public.scan_offer_orders WHERE provider_order_id = _provider_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF bought.amount_paise <> _amount_paise THEN RAISE EXCEPTION 'Captured payment does not match its order' USING ERRCODE = 'PT409'; END IF;
  IF bought.paid_at IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('scan_offer_periods:' || bought.organization_id, 0));
    UPDATE public.scan_offer_orders SET paid_at = now(), provider_payment_id = _provider_payment_id WHERE id = bought.id;
    -- Paying early adds to the end of the same level. It never takes days away.
    SELECT coalesce(max(p.ends_at), now()) INTO starts FROM public.current_offer_periods(bought.organization_id) AS p WHERE p.level = bought.level;
    INSERT INTO public.scan_offer_periods (organization_id, source, level, starts_at, ends_at, order_id)
    VALUES (bought.organization_id, 'paid', bought.level, starts, starts + make_interval(days => bought.days), bought.id);
  ELSIF bought.provider_payment_id <> _provider_payment_id THEN RAISE EXCEPTION 'This order was already paid by another payment' USING ERRCODE = 'PT409';
  END IF;
  RETURN (SELECT p.ends_at FROM public.scan_offer_periods AS p WHERE p.order_id = bought.id);
END;
$$;

-- 3. The second version of an offer can also have its own button: a form against WhatsApp, or two different pages.
ALTER TABLE public.scan_offers
  ADD COLUMN action_b text CHECK (action_b IN ('form', 'whatsapp', 'call', 'link')), -- empty: the same button as the first
  ADD COLUMN phone_b text CHECK (phone_b ~ '^[0-9]{8,15}$'),
  ADD COLUMN url_b text CHECK (url_b ~ '^https://' AND char_length(url_b) <= 500),
  ADD COLUMN compared_from timestamptz NOT NULL DEFAULT now(), -- results count from the last change a visitor can see
  ADD CHECK (coalesce(action_b IN ('whatsapp', 'call'), false) = (phone_b IS NOT NULL) AND coalesce(action_b = 'link', false) = (url_b IS NOT NULL));
CREATE OR REPLACE FUNCTION public.offer_variant(_offer public.scan_offers, _certificate_id uuid)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN coalesce((_offer).headline_b, (_offer).line_b, (_offer).action_b) IS NULL OR get_byte(sha256(convert_to((_offer).id::text || _certificate_id::text, 'UTF8')), 0) < 128 THEN 'a' ELSE 'b' END;
$$;
-- The offer as one side of the comparison shows it.
CREATE FUNCTION public.offer_side(_offer public.scan_offers, _variant text)
RETURNS public.scan_offers LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
BEGIN
  IF _variant = 'b' THEN
    _offer.headline := coalesce(_offer.headline_b, _offer.headline);
    _offer.line := coalesce(_offer.line_b, _offer.line);
    IF _offer.action_b IS NOT NULL THEN _offer.action := _offer.action_b; _offer.phone := _offer.phone_b; _offer.url := _offer.url_b; END IF;
  END IF;
  RETURN _offer;
END;
$$;
-- Everything in an offer that a visitor can see or press.
CREATE FUNCTION public.offer_words(_offer public.scan_offers)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT jsonb_object_agg(w.key, w.value) FROM jsonb_each(jsonb_strip_nulls(to_jsonb(_offer))) AS w
  WHERE w.key IN ('kind', 'headline', 'line', 'headline_b', 'line_b', 'image_url', 'fee', 'starts_on', 'city', 'action', 'phone', 'url', 'action_b', 'phone_b', 'url_b');
$$;
CREATE OR REPLACE FUNCTION public.get_scan_offer(_certificate_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  c public.certificates;
  o public.scan_offers;
  version text;
BEGIN
  IF NOT public.feature_on('scan_offers') THEN RETURN NULL; END IF;
  SELECT * INTO c FROM public.certificates WHERE id = _certificate_id AND status = 'active';
  IF NOT FOUND THEN RETURN NULL; END IF;
  o := public.find_scan_offer(_certificate_id);
  IF o.id IS NOT NULL THEN
    version := public.offer_variant(o, _certificate_id);
    o := public.offer_side(o, version);
    RETURN jsonb_build_object('type', 'offer', 'id', o.id, 'variant', version, 'kind', o.kind, 'issuer', (SELECT b.org_name FROM public.get_org_branding_for_certificate(c.id) AS b),
      'headline', o.headline, 'line', o.line, 'image_url', o.image_url, 'fee', o.fee, 'starts_on', o.starts_on, 'city', o.city, 'action', o.action, 'phone', o.phone, 'url', o.url);
  END IF;
  IF c.valid_until <= now() THEN RETURN NULL; END IF;
  IF NOT public.has_growth_plan(c.organization_id) THEN RETURN jsonb_build_object('type', 'introduction', 'branded', true); END IF;
  IF (SELECT w.hide_introduction FROM public.organizations AS w WHERE w.id = c.organization_id) THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('type', 'introduction', 'branded', false);
END;
$$;
CREATE OR REPLACE FUNCTION public.submit_scan_lead(_certificate_id uuid, _offer_id uuid, _name text, _phone text, _consent text, _website text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  o public.scan_offers := public.find_scan_offer(_certificate_id);
  version text := public.offer_variant(o, _certificate_id);
BEGIN
  o := public.offer_side(o, version);
  IF o.id IS DISTINCT FROM _offer_id OR o.id IS NULL OR o.action <> 'form' THEN RAISE EXCEPTION 'This offer has ended' USING ERRCODE = 'PT409'; END IF;
  PERFORM public.add_scan_lead(o.organization_id, o.id, _certificate_id, version, o.headline, _name, _phone, _consent, _website);
END;
$$;

-- 4. Checks. As before, and the same two promises in Hindi.
CREATE OR REPLACE FUNCTION public.offer_problem(_text text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN _text ~* '(guarant|assur|100 ?%|pakk[ai]|confirm(ed)?).{0,25}(job|placement|salary|income|naukri|result|selection|admission|pass)|(job|placement|salary|income|naukri|selection|admission).{0,25}(guarant|assur|100 ?%|pakk[ai])|गारंटी|गारन्टी|पक्की नौकरी'
      THEN 'An offer cannot promise a job, income, admission or result.'
    WHEN _text ~* '(buy|get|without|no).{0,20}(degree|exam|attendance)|(degree|marksheet|certificate).{0,15}(without|for sale|in [0-9]+ (day|hour))|back ?date|leak(ed)? paper|proxy|impersonat|exam cheat'
      THEN 'An offer cannot sell qualifications or help with cheating.'
    WHEN _text ~* '(cure[sd]?|treats?).{0,20}(disease|cancer|diabetes|covid)|weight loss|double your money|(fixed|sure|guaranteed) returns?|crypto|betting|loan approv|stock tips'
      THEN 'An offer cannot make medical or money promises.'
    WHEN _text ~* 'mlm|multi.?level|network marketing|referral income|join.{0,12}(down)?line'
      THEN 'An offer cannot be for network marketing.'
    WHEN _text ~* 'verified|valid certificate|qertiva|guaranteed|government approved|{[a-z_]+}'
      THEN 'An offer cannot look like part of the verification result or name Qertiva.'
  END;
$$;
-- As before, plus the second button. A change to anything a visitor can see is checked again, and restarts the comparison.
CREATE OR REPLACE FUNCTION public.save_scan_offer(_organization_id uuid, _offer jsonb, _id uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  existing public.scan_offers;
  o public.scan_offers;
  problem text;
  changed boolean;
  address text := '^https://([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,24}(/|\?|$)';
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.require_feature('scan_offers');
  IF public.scan_offer_limit(_organization_id) = 0 THEN RAISE EXCEPTION 'Offers on your verification page come with a paid plan' USING ERRCODE = 'PT403'; END IF;
  IF _id IS NOT NULL THEN
    SELECT * INTO existing FROM public.scan_offers WHERE id = _id AND organization_id = _organization_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Offer unavailable' USING ERRCODE = '42501'; END IF;
    IF existing.status = 'removed' THEN RAISE EXCEPTION 'This offer was removed. Ask for another look, or make a new one.' USING ERRCODE = 'PT409'; END IF;
  END IF;
  -- Only these can be set from outside. Empty text means nothing.
  o := jsonb_populate_record(existing, (SELECT coalesce(jsonb_object_agg(f.key, CASE WHEN jsonb_typeof(f.value) = 'string' AND btrim(f.value #>> '{}') = '' THEN 'null'::jsonb
      WHEN jsonb_typeof(f.value) = 'string' THEN to_jsonb(btrim(f.value #>> '{}')) ELSE f.value END), '{}'::jsonb)
    FROM jsonb_each(_offer) AS f WHERE f.key IN ('kind', 'headline', 'line', 'headline_b', 'line_b', 'image_url', 'fee', 'starts_on', 'city', 'action', 'phone', 'url', 'action_b', 'phone_b', 'url_b',
      'batch_id', 'course', 'issued_from', 'issued_to', 'shows_from', 'shows_until', 'spend_paise')));
  o.phone := CASE WHEN o.action IN ('whatsapp', 'call') THEN ltrim(public.whatsapp_number(o.phone), '+') END; -- digits only, as WhatsApp links want them
  o.phone_b := CASE WHEN o.action_b IN ('whatsapp', 'call') THEN ltrim(public.whatsapp_number(o.phone_b), '+') END;
  o.url := CASE WHEN o.action = 'link' THEN o.url END;
  o.url_b := CASE WHEN o.action_b = 'link' THEN o.url_b END;
  IF o.kind IS NULL OR o.headline IS NULL OR o.action IS NULL THEN RAISE EXCEPTION 'Add a headline and what people can do' USING ERRCODE = 'PT400'; END IF;
  IF (o.action IN ('whatsapp', 'call') AND o.phone IS NULL) OR (o.action_b IN ('whatsapp', 'call') AND o.phone_b IS NULL) THEN RAISE EXCEPTION 'Enter a mobile number' USING ERRCODE = 'PT400'; END IF;
  IF (o.action = 'link' AND coalesce(o.url, '') !~ address) OR (o.action_b = 'link' AND coalesce(o.url_b, '') !~ address) THEN RAISE EXCEPTION 'Enter a full web address that starts with https://' USING ERRCODE = 'PT400'; END IF;
  IF o.batch_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.certificate_batches AS b WHERE b.id = o.batch_id AND b.organization_id = _organization_id) THEN
    RAISE EXCEPTION 'Choose one of your batches' USING ERRCODE = 'PT400';
  END IF;
  problem := public.offer_problem(concat_ws(' ', o.headline, o.line, o.headline_b, o.line_b, o.fee, o.city));
  IF problem IS NOT NULL THEN RAISE EXCEPTION '%', problem USING ERRCODE = 'PT400'; END IF;

  IF _id IS NULL THEN
    INSERT INTO public.scan_offers (organization_id, kind, headline, line, headline_b, line_b, image_url, fee, starts_on, city, action, phone, url, action_b, phone_b, url_b, batch_id, course, issued_from, issued_to, shows_from, shows_until, spend_paise)
    VALUES (_organization_id, o.kind, o.headline, o.line, o.headline_b, o.line_b, o.image_url, o.fee, o.starts_on, o.city, o.action, o.phone, o.url, o.action_b, o.phone_b, o.url_b, o.batch_id, o.course, o.issued_from, o.issued_to, coalesce(o.shows_from, now()), o.shows_until, o.spend_paise)
    RETURNING id INTO _id;
  ELSE
    changed := public.offer_words(o) IS DISTINCT FROM public.offer_words(existing);
    UPDATE public.scan_offers SET kind = o.kind, headline = o.headline, line = o.line, headline_b = o.headline_b, line_b = o.line_b, image_url = o.image_url, fee = o.fee,
      starts_on = o.starts_on, city = o.city, action = o.action, phone = o.phone, url = o.url, action_b = o.action_b, phone_b = o.phone_b, url_b = o.url_b, batch_id = o.batch_id, course = o.course, issued_from = o.issued_from,
      issued_to = o.issued_to, shows_from = coalesce(o.shows_from, existing.shows_from), shows_until = o.shows_until, spend_paise = o.spend_paise, updated_at = now(),
      compared_from = CASE WHEN changed THEN now() ELSE existing.compared_from END,
      -- Words approved once cannot be swapped for others by an organisation we do not know yet.
      status = CASE WHEN existing.status = 'live' AND changed AND public.offer_needs_review(_organization_id, _id) THEN 'review' ELSE existing.status END
    WHERE id = _id;
  END IF;
  RETURN _id;
END;
$$;

-- Who put which words on the page, and when. Filled by the table itself, so no path can leave it out. It stays when an offer or a workspace is deleted.
CREATE TABLE public.scan_offer_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  offer_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  actor_id uuid,
  status text NOT NULL,
  words jsonb NOT NULL,
  removed_reason text,
  appeal text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX scan_offer_history_offer_idx ON public.scan_offer_history(offer_id);
ALTER TABLE public.scan_offer_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.scan_offer_history FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER keep_events BEFORE UPDATE OR DELETE ON public.scan_offer_history FOR EACH ROW EXECUTE FUNCTION public.keep_events();
CREATE TRIGGER keep_all_events BEFORE TRUNCATE ON public.scan_offer_history EXECUTE FUNCTION public.keep_events();
CREATE FUNCTION public.note_offer_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' OR (public.offer_words(NEW), NEW.status, NEW.appeal) IS DISTINCT FROM (public.offer_words(OLD), OLD.status, OLD.appeal) THEN
    INSERT INTO public.scan_offer_history (offer_id, organization_id, actor_id, status, words, removed_reason, appeal)
    VALUES (NEW.id, NEW.organization_id, auth.uid(), NEW.status, public.offer_words(NEW), NEW.removed_reason, NEW.appeal);
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER note_offer_change AFTER INSERT OR UPDATE ON public.scan_offers FOR EACH ROW EXECUTE FUNCTION public.note_offer_change();

-- With an organisation: all of its offers, so that any of them can be taken down, reported or not.
DROP FUNCTION public.support_offer_queue();
CREATE FUNCTION public.support_offer_queue(_organization_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.require_support();
  RETURN coalesce((SELECT jsonb_agg(q.item ORDER BY q.updated_at) FROM (
    SELECT o.updated_at, to_jsonb(o) || jsonb_build_object('org_name', w.name, 'removed_before', (SELECT count(*) FROM public.scan_offers AS x WHERE x.organization_id = o.organization_id AND x.status = 'removed'),
      'reports', (SELECT coalesce(jsonb_agg(jsonb_build_object('reason', r.reason, 'detail', r.detail)), '[]'::jsonb) FROM public.scan_offer_reports AS r WHERE r.offer_id = o.id AND r.resolved_at IS NULL),
      'history', (SELECT coalesce(jsonb_agg(jsonb_build_object('status', h.status, 'headline', h.words->>'headline', 'reason', CASE WHEN h.status = 'removed' THEN coalesce('Asked for another look: ' || h.appeal, h.removed_reason) END, 'who', u.email, 'at', h.created_at) ORDER BY h.id), '[]'::jsonb)
        FROM public.scan_offer_history AS h LEFT JOIN auth.users AS u ON u.id = h.actor_id WHERE h.offer_id = o.id)) AS item
    FROM public.scan_offers AS o JOIN public.organizations AS w ON w.id = o.organization_id
    WHERE CASE WHEN _organization_id IS NOT NULL THEN o.organization_id = _organization_id
      ELSE o.status = 'review' OR (o.status = 'removed' AND o.appeal IS NOT NULL) OR EXISTS (SELECT 1 FROM public.scan_offer_reports AS r WHERE r.offer_id = o.id AND r.resolved_at IS NULL) END
    ORDER BY o.updated_at LIMIT 50) AS q), '[]'::jsonb);
END;
$$;
ALTER TABLE public.issuer_emails DROP CONSTRAINT issuer_emails_kind_check, ADD CONSTRAINT issuer_emails_kind_check CHECK (kind IN
  ('lead', 'ending', 'monthly_report', 'scan_spike', 'scan_drop', 'delivery_problem', 'correction_request', 'offer_removed', 'offer_approved', 'email_suspended', 'sender_stopped', 'batch_copy'));
-- As before, and: words that changed while they were being read cannot be approved, and the issuer is told of a yes as well as a no.
DROP FUNCTION public.support_decide_offer(uuid, boolean, text);
CREATE FUNCTION public.support_decide_offer(_id uuid, _allow boolean, _reason text, _seen timestamptz DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := public.require_support();
  offer public.scan_offers;
BEGIN
  SELECT * INTO offer FROM public.scan_offers WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Offer unavailable' USING ERRCODE = 'PT404'; END IF;
  IF _allow AND _seen <> offer.updated_at THEN RAISE EXCEPTION 'The issuer changed this offer while you were reading it. Read it again.' USING ERRCODE = 'PT409'; END IF;
  INSERT INTO public.support_actions (actor_id, organization_id, action, detail, reason)
  VALUES (actor, offer.organization_id, CASE WHEN _allow THEN 'allow_offer' ELSE 'remove_offer' END, jsonb_build_object('offer', _id, 'headline', offer.headline), _reason);
  UPDATE public.scan_offer_reports SET resolved_at = now() WHERE offer_id = _id AND resolved_at IS NULL;
  IF _allow THEN
    UPDATE public.scan_offers SET status = CASE WHEN status IN ('review', 'removed') THEN 'live' ELSE status END, removed_reason = NULL, appeal = NULL,
      published_at = CASE WHEN status IN ('review', 'removed') THEN coalesce(published_at, now()) ELSE published_at END, updated_at = now() WHERE id = _id;
    IF offer.status IN ('review', 'removed') THEN
      INSERT INTO public.scan_offer_events (organization_id, offer_id, event) VALUES (offer.organization_id, _id, 'published');
      PERFORM public.queue_issuer_email(offer.organization_id, 'offer_approved', 'offer_approved:' || _id || ':' || extract(epoch FROM now()), jsonb_build_object('headline', offer.headline));
    END IF;
    RETURN;
  END IF;
  UPDATE public.scan_offers SET status = 'removed', removed_reason = _reason, appeal = NULL, updated_at = now() WHERE id = _id;
  INSERT INTO public.scan_offer_events (organization_id, offer_id, event) VALUES (offer.organization_id, _id, 'removed');
  -- The third removal ends this organisation's offers. Its certificates and their verification are not touched.
  IF (SELECT count(*) FROM public.scan_offers AS o WHERE o.organization_id = offer.organization_id AND o.status = 'removed') >= 3 THEN
    UPDATE public.organizations SET offers_blocked_at = coalesce(offers_blocked_at, now()) WHERE id = offer.organization_id;
  END IF;
  PERFORM public.queue_issuer_email(offer.organization_id, 'offer_removed', 'offer_removed:' || _id || ':' || extract(epoch FROM now()), jsonb_build_object('headline', offer.headline, 'reason', _reason));
END;
$$;

-- 5. Results. Only what happened since the last change counts. Two forms are judged by enquiries; anything else by presses, because we cannot see a chat, a call or another website.
CREATE OR REPLACE FUNCTION public.get_offer_results(_offer_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  o public.scan_offers;
  sides jsonb;
  judged text;
  na numeric; nb numeric; xa numeric; xb numeric; pooled numeric; gap numeric;
  winner text;
BEGIN
  SELECT * INTO o FROM public.scan_offers WHERE id = _offer_id;
  IF NOT FOUND OR NOT public.is_org_admin(auth.uid(), o.organization_id) THEN RAISE EXCEPTION 'Offer unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.require_growth_plan(o.organization_id);
  judged := CASE WHEN o.action = 'form' AND coalesce(o.action_b, 'form') = 'form' THEN 'answered' ELSE 'pressed' END;
  SELECT jsonb_object_agg(s.side, jsonb_build_object(
    'shown', (SELECT count(DISTINCT e.certificate_id) FROM public.scan_offer_events AS e WHERE e.offer_id = o.id AND e.variant = s.side AND e.event = 'shown' AND e.created_at >= o.compared_from),
    'pressed', (SELECT count(DISTINCT e.certificate_id) FROM public.scan_offer_events AS e WHERE e.offer_id = o.id AND e.variant = s.side AND e.event = 'pressed' AND e.created_at >= o.compared_from),
    'answered', (SELECT count(DISTINCT l.certificate_id) FROM public.scan_leads AS l WHERE l.offer_id = o.id AND l.variant = s.side AND l.created_at >= o.compared_from),
    'leads', (SELECT count(*) FROM public.scan_leads AS l WHERE l.offer_id = o.id AND l.variant = s.side AND l.created_at >= o.compared_from),
    'admitted', (SELECT count(*) FROM public.scan_leads AS l WHERE l.offer_id = o.id AND l.variant = s.side AND l.status = 'admitted' AND l.created_at >= o.compared_from))) INTO sides
  FROM (VALUES ('a'), ('b')) AS s(side);
  IF coalesce(o.headline_b, o.line_b, o.action_b) IS NOT NULL THEN
    na := (sides->'a'->>'shown')::numeric; nb := (sides->'b'->>'shown')::numeric;
    xa := least(na, (sides->'a'->>judged)::numeric); xb := least(nb, (sides->'b'->>judged)::numeric);
    IF na >= 100 AND nb >= 100 AND xa + xb >= 20 AND xa + xb < na + nb THEN
      pooled := (xa + xb) / (na + nb); gap := (xa / na - xb / nb) / sqrt(pooled * (1 - pooled) * (1 / na + 1 / nb));
      winner := CASE WHEN gap > 2.576 THEN 'a' WHEN gap < -2.576 THEN 'b' END;
    END IF;
  END IF;
  RETURN jsonb_build_object('compares', coalesce(o.headline_b, o.line_b, o.action_b) IS NOT NULL, 'sides', sides, 'judged', judged, 'since', o.compared_from, 'winner', winner, 'enough', coalesce(na >= 100 AND nb >= 100 AND xa + xb >= 20, false),
    'statuses', (SELECT jsonb_build_object('new', count(*) FILTER (WHERE l.status = 'new'), 'contacted', count(*) FILTER (WHERE l.status = 'contacted'), 'admitted', count(*) FILTER (WHERE l.status = 'admitted'), 'not_interested', count(*) FILTER (WHERE l.status = 'not_interested')) FROM public.scan_leads AS l WHERE l.offer_id = o.id),
    'cost_per_lead_paise', (SELECT round(o.spend_paise::numeric / nullif(count(*), 0)) FROM public.scan_leads AS l WHERE l.offer_id = o.id));
END;
$$;

-- As before, plus Institute's included time, and what was paid for each period beside the enquiries that came in it.
CREATE OR REPLACE FUNCTION public.list_scan_offers(_organization_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('limit', public.scan_offer_limit(_organization_id), 'plan', w.plan, 'review', public.offer_needs_review(_organization_id),
    'blocked', w.offers_blocked_at IS NOT NULL, 'hide_introduction', w.hide_introduction,
    'trial', w.plan = 'growth' AND public.feature_on('scan_offer_prices') AND public.feature_on('scan_offer_trial') AND NOT EXISTS (SELECT 1 FROM public.scan_offer_free_uses AS f WHERE f.account_id = w.owner_id AND f.source = 'trial'),
    'included', w.plan = 'institute' AND public.feature_on('scan_offer_prices') AND NOT EXISTS (SELECT 1 FROM public.scan_offer_free_uses AS f WHERE f.account_id = w.owner_id AND f.source = 'included'),
    'period', (SELECT jsonb_build_object('source', p.source, 'level', p.level, 'ends_at', p.ends_at) FROM public.current_offer_periods(w.id) AS p ORDER BY p.ends_at DESC LIMIT 1),
    'costs', (SELECT coalesce(jsonb_agg(to_jsonb(k) ORDER BY k.starts_at DESC), '[]'::jsonb) FROM (
      SELECT p.source, p.starts_at, p.ends_at, coalesce(b.amount_paise, 0) AS paid_paise, l.* FROM public.scan_offer_periods AS p LEFT JOIN public.scan_offer_orders AS b ON b.id = p.order_id
      CROSS JOIN LATERAL (SELECT count(*) AS leads, count(*) FILTER (WHERE x.doubtful) AS doubtful, count(*) FILTER (WHERE x.status = 'admitted') AS admitted FROM public.scan_leads AS x
        WHERE x.organization_id = w.id AND x.offer_id IS NOT NULL AND x.created_at >= p.starts_at AND x.created_at < p.ends_at) AS l
      WHERE p.organization_id = w.id AND p.starts_at <= now() ORDER BY p.starts_at DESC LIMIT 8) AS k),
    'prices', CASE WHEN public.feature_on('scan_offer_prices') THEN (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.amount_paise) FROM public.scan_offer_prices AS p WHERE p.level = w.plan) END,
    'courses', (SELECT coalesce(jsonb_agg(DISTINCT public.certificate_course(c.recipient_data)) FILTER (WHERE public.certificate_course(c.recipient_data) IS NOT NULL), '[]'::jsonb) FROM public.certificates AS c WHERE c.organization_id = w.id AND c.status <> 'draft'),
    'offers', coalesce((SELECT jsonb_agg((to_jsonb(o) - 'organization_id') || jsonb_build_object(
        'shown', (SELECT count(*) FROM public.scan_offer_events AS e WHERE e.offer_id = o.id AND e.event = 'shown'),
        'pressed', (SELECT count(*) FROM public.scan_offer_events AS e WHERE e.offer_id = o.id AND e.event = 'pressed'),
        'leads', (SELECT count(*) FROM public.scan_leads AS l WHERE l.offer_id = o.id)) ORDER BY o.created_at DESC) FROM public.scan_offers AS o WHERE o.organization_id = w.id), '[]'::jsonb))
  FROM (SELECT o.*, public.organization_plan(o.id) AS plan FROM public.organizations AS o WHERE o.id = _organization_id) AS w WHERE public.is_org_admin(auth.uid(), w.id);
$$;

-- 6. Lists that add up. Enquiries that share one time are never split between two pages, and each names the version it answered.
DROP FUNCTION public.list_scan_leads(uuid, uuid, text, timestamptz);
CREATE FUNCTION public.list_scan_leads(_organization_id uuid, _offer_id uuid DEFAULT NULL, _status text DEFAULT NULL, _before timestamptz DEFAULT NULL)
RETURNS TABLE(id uuid, created_at timestamptz, name text, phone text, status text, doubtful boolean, offer_id uuid, headline text, variant text, consent text, serial_number text, batch text, course text, history jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT l.id, l.created_at, l.name, l.phone, l.status, l.doubtful, o.id, coalesce((public.offer_side(o, l.variant)).headline, 'Request to renew'), l.variant, l.consent, c.serial_number, b.name, public.certificate_course(c.recipient_data),
    (SELECT jsonb_agg(jsonb_build_object('status', h.status, 'at', h.created_at) ORDER BY h.id) FROM public.scan_lead_changes AS h WHERE h.lead_id = l.id)
  FROM public.scan_leads AS l LEFT JOIN public.scan_offers AS o ON o.id = l.offer_id
  LEFT JOIN public.certificates AS c ON c.id = l.certificate_id LEFT JOIN public.certificate_batches AS b ON b.id = c.batch_id
  WHERE l.organization_id = _organization_id AND public.is_org_admin(auth.uid(), _organization_id)
    AND (_offer_id IS NULL OR l.offer_id = _offer_id) AND (_status IS NULL OR l.status = _status) AND (_before IS NULL OR l.created_at < _before)
  ORDER BY l.created_at DESC FETCH FIRST 500 ROWS WITH TIES;
$$;
CREATE OR REPLACE FUNCTION public.api_read(_key_hash text, _what text, _after timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE org uuid := public.use_api_key(_key_hash);
BEGIN
  IF _what = 'stats' THEN RETURN public.certificate_journey(org, NULL, NULL, NULL, NULL, NULL); END IF;
  IF _what = 'leads' THEN
    RETURN (SELECT jsonb_build_object('total', (SELECT count(*) FROM public.scan_leads AS l WHERE l.organization_id = org), 'leads', coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.created_at, l.id), '[]'::jsonb)) FROM (
      SELECT l.id, l.name, l.phone, l.status, l.doubtful, l.consent, l.created_at, (public.offer_side(o, l.variant)).headline AS offer, l.variant AS version FROM public.scan_leads AS l LEFT JOIN public.scan_offers AS o ON o.id = l.offer_id
      WHERE l.organization_id = org AND (_after IS NULL OR l.created_at > _after) ORDER BY l.created_at FETCH FIRST 200 ROWS WITH TIES) AS l);
  END IF;
  IF _what = 'certificates' THEN
    IF public.organization_plan(org) NOT IN ('institute', 'enterprise') THEN RAISE EXCEPTION 'Exporting records through the API comes with the Institute plan' USING ERRCODE = 'PT403'; END IF;
    RETURN (SELECT jsonb_build_object('certificates', coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.issued_at, c.code), '[]'::jsonb)) FROM (
      SELECT c.serial_number AS code, c.recipient_name, c.status, c.issued_at, c.valid_until, public.certificate_course(c.recipient_data) AS course, c.verification_token,
        (SELECT count(*) FROM public.certificate_verifications AS v WHERE v.certificate_id = c.id AND v.event_type = 'verification') AS checks
      FROM public.certificates AS c WHERE c.organization_id = org AND c.status <> 'draft' AND (_after IS NULL OR c.issued_at > _after)
      -- A batch shares one time, so a page ends only between batches.
      ORDER BY c.issued_at FETCH FIRST 500 ROWS WITH TIES) AS c);
  END IF;
  RAISE EXCEPTION 'Not found' USING ERRCODE = 'PT404';
END;
$$;

REVOKE ALL ON FUNCTION public.current_offer_periods(uuid), public.offer_side(public.scan_offers, text), public.offer_words(public.scan_offers), public.note_offer_change(),
  public.support_offer_queue(uuid), public.support_decide_offer(uuid, boolean, text, timestamptz), public.list_scan_leads(uuid, uuid, text, timestamptz) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.support_offer_queue(uuid), public.support_decide_offer(uuid, boolean, text, timestamptz), public.list_scan_leads(uuid, uuid, text, timestamptz) TO authenticated;
