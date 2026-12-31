-- An issuer's next course, shown under the verdict on its own certificates' verification pages.
-- Everything here is off until the scan_offers switch is on.
CREATE TABLE public.scan_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('course', 'demo', 'webinar', 'scholarship', 'centre', 'renewal', 'link')),
  headline text NOT NULL CHECK (char_length(headline) BETWEEN 1 AND 60),
  line text CHECK (char_length(line) <= 120),
  headline_b text CHECK (char_length(headline_b) BETWEEN 1 AND 60), -- the second wording, for a comparison
  line_b text CHECK (char_length(line_b) <= 120),
  image_url text CHECK (image_url ~ '^https://' AND char_length(image_url) <= 500),
  fee text CHECK (char_length(fee) <= 40),
  starts_on date,
  city text CHECK (char_length(city) <= 60),
  action text NOT NULL CHECK (action IN ('form', 'whatsapp', 'call', 'link')),
  phone text CHECK (phone ~ '^[0-9]{8,15}$'),
  url text CHECK (url ~ '^https://' AND char_length(url) <= 500),
  batch_id uuid REFERENCES public.certificate_batches(id) ON DELETE CASCADE,
  course text CHECK (char_length(course) <= 200),
  issued_from date,
  issued_to date,
  shows_from timestamptz NOT NULL DEFAULT now(),
  shows_until timestamptz,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'review', 'live', 'paused', 'removed')),
  removed_reason text,
  appeal text CHECK (char_length(appeal) <= 500),
  spend_paise bigint CHECK (spend_paise >= 0),
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((action IN ('whatsapp', 'call')) = (phone IS NOT NULL) AND (action = 'link') = (url IS NOT NULL)),
  CHECK (batch_id IS NULL OR course IS NULL),
  CHECK (shows_until IS NULL OR shows_until > shows_from),
  CHECK (issued_to IS NULL OR issued_from IS NULL OR issued_to >= issued_from)
);
CREATE INDEX scan_offers_live_idx ON public.scan_offers(organization_id) WHERE status = 'live';
CREATE INDEX scan_offers_review_idx ON public.scan_offers(updated_at) WHERE status = 'review' OR appeal IS NOT NULL;

CREATE TABLE public.scan_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  offer_id uuid REFERENCES public.scan_offers(id) ON DELETE CASCADE, -- empty for a request to renew
  certificate_id uuid REFERENCES public.certificates(id) ON DELETE SET NULL, -- where the enquiry started, not who made it
  name text NOT NULL,
  phone text NOT NULL,
  consent text NOT NULL, -- the exact words agreed to
  variant text NOT NULL DEFAULT 'a' CHECK (variant IN ('a', 'b')),
  doubtful boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'admitted', 'not_interested')),
  visitor text,
  anonymised_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX scan_leads_organization_idx ON public.scan_leads(organization_id, created_at DESC);
CREATE INDEX scan_leads_phone_idx ON public.scan_leads(phone, created_at);
CREATE TABLE public.scan_lead_changes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lead_id uuid NOT NULL REFERENCES public.scan_leads(id) ON DELETE CASCADE,
  status text NOT NULL,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX scan_lead_changes_lead_idx ON public.scan_lead_changes(lead_id);

-- What was seen and pressed. IDs and categories only. offer_id is empty for Qertiva's own line.
CREATE TABLE public.scan_offer_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  offer_id uuid REFERENCES public.scan_offers(id) ON DELETE CASCADE,
  certificate_id uuid REFERENCES public.certificates(id) ON DELETE CASCADE,
  event text NOT NULL CHECK (event IN ('shown', 'pressed', 'hidden', 'published', 'removed')),
  variant text CHECK (variant IN ('a', 'b')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX scan_offer_events_organization_idx ON public.scan_offer_events(organization_id, created_at);
CREATE INDEX scan_offer_events_certificate_idx ON public.scan_offer_events(certificate_id, created_at);
CREATE TABLE public.scan_offer_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id uuid NOT NULL REFERENCES public.scan_offers(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (reason IN ('false_promise', 'not_a_course', 'offensive', 'pretends_to_be_someone', 'other')),
  detail text CHECK (char_length(detail) <= 500),
  visitor text,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
-- A paid or trial period. Used only while scan_offer_prices is on.
CREATE TABLE public.scan_offer_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('trial', 'paid', 'support')),
  level text NOT NULL CHECK (level IN ('starter', 'growth', 'institute')),
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL,
  order_id uuid UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE UNIQUE INDEX scan_offer_one_trial_idx ON public.scan_offer_periods(organization_id) WHERE source = 'trial';
CREATE INDEX scan_offer_periods_organization_idx ON public.scan_offer_periods(organization_id, ends_at);
-- The recommended prices, waiting for approval. Shown nowhere while scan_offer_prices is off.
CREATE TABLE public.scan_offer_prices (
  level text NOT NULL CHECK (level IN ('starter', 'growth', 'institute')),
  days integer NOT NULL CHECK (days IN (90, 365)),
  amount_paise integer NOT NULL CHECK (amount_paise >= 100),
  PRIMARY KEY (level, days)
);
INSERT INTO public.scan_offer_prices VALUES ('starter', 90, 49900), ('growth', 90, 99900), ('growth', 365, 349900), ('institute', 90, 199900), ('institute', 365, 699900);
CREATE TABLE public.scan_offer_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  account_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  level text NOT NULL,
  days integer NOT NULL,
  amount_paise integer NOT NULL,
  provider_order_id text UNIQUE,
  provider_payment_id text UNIQUE,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.organizations
  ADD COLUMN hide_introduction boolean NOT NULL DEFAULT false, -- Growth and above: no "Issue certificates like this" line
  ADD COLUMN offers_blocked_at timestamptz;

DO $$ DECLARE name text; BEGIN
  FOREACH name IN ARRAY ARRAY['scan_offers', 'scan_leads', 'scan_lead_changes', 'scan_offer_events', 'scan_offer_reports', 'scan_offer_periods', 'scan_offer_prices', 'scan_offer_orders'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated, service_role', name);
  END LOOP;
END $$;
CREATE FUNCTION public.guard_offer_block()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') AND (NEW.offers_blocked_at IS DISTINCT FROM OLD.offers_blocked_at) THEN
    RAISE EXCEPTION 'Only support can change this' USING ERRCODE = '42501';
  END IF;
  IF current_user IN ('anon', 'authenticated') AND NEW.hide_introduction AND NOT OLD.hide_introduction AND NOT public.has_growth_plan(NEW.id) THEN
    RAISE EXCEPTION 'Hiding this line comes with the Growth plan' USING ERRCODE = 'PT403';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_offer_block BEFORE UPDATE OF offers_blocked_at, hide_introduction ON public.organizations
FOR EACH ROW EXECUTE FUNCTION public.guard_offer_block();

-- The course a certificate is for: the column most sheets use.
CREATE FUNCTION public.certificate_course(_data jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT nullif(btrim(d.value), '') FROM jsonb_each_text(CASE WHEN jsonb_typeof(_data) = 'object' THEN _data ELSE '{}'::jsonb END) AS d
  WHERE lower(regexp_replace(d.key, '[^a-zA-Z]', '', 'g')) IN ('course', 'coursename', 'coursetitle', 'program', 'programme', 'training')
  ORDER BY d.key LIMIT 1;
$$;

-- Words that are never allowed. A person also reads an institute's first offer, in any language.
CREATE FUNCTION public.offer_problem(_text text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN _text ~* '(guarant|assur|100 ?%|pakk[ai]|confirm(ed)?).{0,25}(job|placement|salary|income|naukri|result|selection|admission|pass)|(job|placement|salary|income|naukri|selection|admission).{0,25}(guarant|assur|100 ?%|pakk[ai])'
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

CREATE FUNCTION public.scan_offer_limit(_organization_id uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN NOT public.feature_on('scan_offers') OR (SELECT o.offers_blocked_at IS NOT NULL FROM public.organizations AS o WHERE o.id = _organization_id) THEN 0
    ELSE coalesce((SELECT max(CASE l.level WHEN 'starter' THEN 1 WHEN 'growth' THEN 3 WHEN 'institute' THEN 1000 WHEN 'enterprise' THEN 1000 ELSE 0 END)
      FROM (SELECT public.organization_plan(_organization_id) AS level WHERE NOT public.feature_on('scan_offer_prices')
        UNION ALL SELECT p.level FROM public.scan_offer_periods AS p WHERE p.organization_id = _organization_id AND now() >= p.starts_at AND now() < p.ends_at) AS l), 0) END;
$$;

CREATE FUNCTION public.start_offer_trial(_organization_id uuid)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE until timestamptz;
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.require_feature('scan_offers'); PERFORM public.require_feature('scan_offer_trial');
  INSERT INTO public.scan_offer_periods (organization_id, source, level, ends_at) VALUES (_organization_id, 'trial', 'growth', now() + interval '30 days')
  ON CONFLICT DO NOTHING RETURNING ends_at INTO until;
  IF until IS NULL THEN RAISE EXCEPTION 'The free trial has already been used' USING ERRCODE = 'PT409'; END IF;
  RETURN until;
END;
$$;

CREATE FUNCTION public.save_scan_offer(_organization_id uuid, _offer jsonb, _id uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  existing public.scan_offers;
  o public.scan_offers;
  problem text;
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
    FROM jsonb_each(_offer) AS f WHERE f.key IN ('kind', 'headline', 'line', 'headline_b', 'line_b', 'image_url', 'fee', 'starts_on', 'city', 'action', 'phone', 'url',
      'batch_id', 'course', 'issued_from', 'issued_to', 'shows_from', 'shows_until', 'spend_paise')));
  o.phone := CASE WHEN o.action IN ('whatsapp', 'call') THEN ltrim(public.whatsapp_number(o.phone), '+') END; -- digits only, as WhatsApp links want them
  o.url := CASE WHEN o.action = 'link' THEN o.url END;
  IF o.kind IS NULL OR o.headline IS NULL OR o.action IS NULL THEN RAISE EXCEPTION 'Add a headline and what people can do' USING ERRCODE = 'PT400'; END IF;
  IF o.action IN ('whatsapp', 'call') AND o.phone IS NULL THEN RAISE EXCEPTION 'Enter a mobile number' USING ERRCODE = 'PT400'; END IF;
  IF o.action = 'link' AND (o.url IS NULL OR o.url !~ '^https://([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,24}(/|\?|$)') THEN RAISE EXCEPTION 'Enter a full web address that starts with https://' USING ERRCODE = 'PT400'; END IF;
  IF o.batch_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.certificate_batches AS b WHERE b.id = o.batch_id AND b.organization_id = _organization_id) THEN
    RAISE EXCEPTION 'Choose one of your batches' USING ERRCODE = 'PT400';
  END IF;
  problem := public.offer_problem(concat_ws(' ', o.headline, o.line, o.headline_b, o.line_b, o.fee, o.city));
  IF problem IS NOT NULL THEN RAISE EXCEPTION '%', problem USING ERRCODE = 'PT400'; END IF;

  IF _id IS NULL THEN
    INSERT INTO public.scan_offers (organization_id, kind, headline, line, headline_b, line_b, image_url, fee, starts_on, city, action, phone, url, batch_id, course, issued_from, issued_to, shows_from, shows_until, spend_paise)
    VALUES (_organization_id, o.kind, o.headline, o.line, o.headline_b, o.line_b, o.image_url, o.fee, o.starts_on, o.city, o.action, o.phone, o.url, o.batch_id, o.course, o.issued_from, o.issued_to, coalesce(o.shows_from, now()), o.shows_until, o.spend_paise)
    RETURNING id INTO _id;
  ELSE
    UPDATE public.scan_offers SET kind = o.kind, headline = o.headline, line = o.line, headline_b = o.headline_b, line_b = o.line_b, image_url = o.image_url, fee = o.fee,
      starts_on = o.starts_on, city = o.city, action = o.action, phone = o.phone, url = o.url, batch_id = o.batch_id, course = o.course, issued_from = o.issued_from,
      issued_to = o.issued_to, shows_from = coalesce(o.shows_from, existing.shows_from), shows_until = o.shows_until, spend_paise = o.spend_paise, updated_at = now(),
      -- Words approved once cannot be swapped for others by an organisation we do not know yet.
      status = CASE WHEN existing.status = 'live' AND public.offer_needs_review(_organization_id, _id)
        AND (o.headline, o.line, o.headline_b, o.line_b, o.image_url, o.url, o.phone) IS DISTINCT FROM
          (existing.headline, existing.line, existing.headline_b, existing.line_b, existing.image_url, existing.url, existing.phone) THEN 'review' ELSE existing.status END
    WHERE id = _id;
  END IF;
  RETURN _id;
END;
$$;
-- True until one offer has been live for 7 days without being removed, and always after two removals.
CREATE FUNCTION public.offer_needs_review(_organization_id uuid, _except uuid DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT (SELECT count(*) FROM public.scan_offers AS o WHERE o.organization_id = _organization_id AND o.status = 'removed') >= 2
    OR NOT EXISTS (SELECT 1 FROM public.scan_offers AS o WHERE o.organization_id = _organization_id AND o.status IN ('live', 'paused') AND o.published_at < now() - interval '7 days');
$$;
CREATE FUNCTION public.set_scan_offer_status(_id uuid, _publish boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  offer public.scan_offers;
  new_status text;
BEGIN
  SELECT * INTO offer FROM public.scan_offers AS o WHERE o.id = _id AND public.is_org_admin(auth.uid(), o.organization_id) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Offer unavailable' USING ERRCODE = '42501'; END IF;
  IF offer.status = 'removed' THEN RAISE EXCEPTION 'This offer was removed. Ask for another look, or make a new one.' USING ERRCODE = 'PT409'; END IF;
  IF NOT _publish THEN new_status := CASE WHEN offer.published_at IS NULL THEN 'draft' ELSE 'paused' END;
  ELSE
    PERFORM public.require_feature('scan_offers');
    PERFORM pg_advisory_xact_lock(hashtextextended('scan_offers:' || offer.organization_id, 0));
    IF offer.status NOT IN ('live', 'review') AND (SELECT count(*) FROM public.scan_offers AS o WHERE o.organization_id = offer.organization_id AND o.status IN ('live', 'review')
        AND (o.shows_until IS NULL OR o.shows_until > now())) >= public.scan_offer_limit(offer.organization_id) THEN
      RAISE EXCEPTION 'You have used every offer your plan includes. Pause one first.' USING ERRCODE = 'PT403';
    END IF;
    new_status := CASE WHEN offer.status = 'live' THEN 'live' WHEN public.offer_needs_review(offer.organization_id) THEN 'review' ELSE 'live' END;
  END IF;
  UPDATE public.scan_offers SET status = new_status, updated_at = now(), published_at = CASE WHEN new_status = 'live' THEN coalesce(published_at, now()) ELSE published_at END WHERE id = _id;
  IF new_status = 'live' AND offer.status <> 'live' THEN
    INSERT INTO public.scan_offer_events (organization_id, offer_id, event) VALUES (offer.organization_id, _id, 'published');
  END IF;
  RETURN new_status;
END;
$$;
CREATE FUNCTION public.appeal_scan_offer(_id uuid, _message text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF nullif(btrim(_message), '') IS NULL OR char_length(_message) > 500 THEN RAISE EXCEPTION 'Write 1 to 500 characters' USING ERRCODE = 'PT400'; END IF;
  UPDATE public.scan_offers AS o SET appeal = btrim(_message), updated_at = now()
  WHERE o.id = _id AND o.status = 'removed' AND o.appeal IS NULL AND public.is_org_admin(auth.uid(), o.organization_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'You have already asked, or this offer was not removed' USING ERRCODE = 'PT409'; END IF;
END;
$$;

-- The one offer for a certificate: for its batch, else its course, else everyone.
CREATE FUNCTION public.find_scan_offer(_certificate_id uuid)
RETURNS public.scan_offers LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT o.* FROM public.certificates AS c JOIN public.scan_offers AS o ON o.organization_id = c.organization_id
  WHERE c.id = _certificate_id AND c.status = 'active' AND o.status = 'live' AND public.scan_offer_limit(c.organization_id) > 0
    AND o.shows_from <= now() AND (o.shows_until IS NULL OR o.shows_until > now())
    -- A renewal offer beside a certificate that is still valid would suggest something is wrong with it.
    AND (o.kind = 'renewal') = coalesce(c.valid_until <= now(), false)
    AND (o.batch_id IS NULL OR o.batch_id = c.batch_id)
    AND (o.course IS NULL OR lower(o.course) = lower(public.certificate_course(c.recipient_data)))
    AND (o.issued_from IS NULL OR (c.issued_at AT TIME ZONE 'Asia/Kolkata')::date >= o.issued_from)
    AND (o.issued_to IS NULL OR (c.issued_at AT TIME ZONE 'Asia/Kolkata')::date <= o.issued_to)
  ORDER BY (o.batch_id IS NOT NULL) DESC, (o.course IS NOT NULL) DESC, (o.issued_from IS NOT NULL OR o.issued_to IS NOT NULL) DESC, o.published_at DESC, o.id LIMIT 1;
$$;
-- Half of the certificates show the second wording, always the same half.
CREATE FUNCTION public.offer_variant(_offer public.scan_offers, _certificate_id uuid)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN (_offer).headline_b IS NULL OR get_byte(sha256(convert_to((_offer).id::text || _certificate_id::text, 'UTF8')), 0) < 128 THEN 'a' ELSE 'b' END;
$$;
-- Asked for after the verdict is on the screen. NULL means show nothing.
CREATE FUNCTION public.get_scan_offer(_certificate_id uuid)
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
    RETURN jsonb_build_object('type', 'offer', 'id', o.id, 'variant', version, 'kind', o.kind, 'issuer', (SELECT b.org_name FROM public.get_org_branding_for_certificate(c.id) AS b),
      'headline', CASE version WHEN 'b' THEN o.headline_b ELSE o.headline END, 'line', CASE version WHEN 'b' THEN coalesce(o.line_b, o.line) ELSE o.line END,
      'image_url', o.image_url, 'fee', o.fee, 'starts_on', o.starts_on, 'city', o.city, 'action', o.action, 'phone', o.phone, 'url', o.url);
  END IF;
  IF c.valid_until <= now() THEN RETURN NULL; END IF;
  IF NOT public.has_growth_plan(c.organization_id) THEN RETURN jsonb_build_object('type', 'introduction', 'branded', true); END IF;
  IF (SELECT w.hide_introduction FROM public.organizations AS w WHERE w.id = c.organization_id) THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('type', 'introduction', 'branded', false);
END;
$$;
CREATE FUNCTION public.log_scan_offer(_certificate_id uuid, _event text, _offer_id uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.scan_offers;
BEGIN
  IF _event NOT IN ('shown', 'pressed', 'hidden') OR NOT public.feature_on('scan_offers') THEN RETURN; END IF;
  IF (SELECT count(*) FROM (SELECT 1 FROM public.scan_offer_events AS e WHERE e.certificate_id = _certificate_id AND e.created_at > now() - interval '1 minute' LIMIT 60) AS recent) >= 60 THEN RETURN; END IF;
  IF _offer_id IS NOT NULL THEN
    o := public.find_scan_offer(_certificate_id);
    IF o.id IS DISTINCT FROM _offer_id THEN RETURN; END IF;
  END IF;
  INSERT INTO public.scan_offer_events (organization_id, offer_id, certificate_id, event, variant)
  SELECT c.organization_id, _offer_id, c.id, _event, CASE WHEN _offer_id IS NOT NULL THEN public.offer_variant(o, c.id) END
  FROM public.certificates AS c WHERE c.id = _certificate_id AND c.status = 'active';
END;
$$;

-- `_website` is a field people cannot see. Programs fill it in, and get the same answer as everyone else.
-- Used only by the two functions after it.
CREATE FUNCTION public.add_scan_lead(_organization_id uuid, _offer_id uuid, _certificate_id uuid, _variant text, _about text, _name text, _phone text, _consent text, _website text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  source uuid := coalesce(_offer_id, _certificate_id);
  person text := nullif(btrim(regexp_replace(_name, '\s+', ' ', 'g')), '');
  number text := ltrim(public.whatsapp_number(_phone), '+');
  who text := public.visitor_key(source, NULL);
  lead uuid;
BEGIN
  IF person IS NULL OR char_length(person) > 100 OR person ~* '(://|www\.)' THEN RAISE EXCEPTION 'Enter your name' USING ERRCODE = 'PT400'; END IF;
  IF number IS NULL THEN RAISE EXCEPTION 'Enter a 10-digit mobile number' USING ERRCODE = 'PT400'; END IF;
  IF nullif(btrim(_consent), '') IS NULL OR char_length(_consent) > 300 THEN RAISE EXCEPTION 'Tick the box to agree first' USING ERRCODE = 'PT400'; END IF;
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
CREATE FUNCTION public.submit_scan_lead(_certificate_id uuid, _offer_id uuid, _name text, _phone text, _consent text, _website text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.scan_offers := public.find_scan_offer(_certificate_id);
BEGIN
  IF o.id IS DISTINCT FROM _offer_id OR o.id IS NULL OR o.action <> 'form' THEN RAISE EXCEPTION 'This offer has ended' USING ERRCODE = 'PT409'; END IF;
  PERFORM public.add_scan_lead(o.organization_id, o.id, _certificate_id, public.offer_variant(o, _certificate_id), o.headline, _name, _phone, _consent, _website);
END;
$$;

CREATE FUNCTION public.list_scan_offers(_organization_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('limit', public.scan_offer_limit(_organization_id), 'plan', public.organization_plan(_organization_id), 'review', public.offer_needs_review(_organization_id),
    'blocked', w.offers_blocked_at IS NOT NULL, 'hide_introduction', w.hide_introduction,
    'trial', public.feature_on('scan_offer_trial') AND NOT EXISTS (SELECT 1 FROM public.scan_offer_periods AS p WHERE p.organization_id = w.id AND p.source = 'trial'),
    'period', (SELECT jsonb_build_object('source', p.source, 'level', p.level, 'ends_at', p.ends_at) FROM public.scan_offer_periods AS p WHERE p.organization_id = w.id AND p.ends_at > now() ORDER BY p.ends_at DESC LIMIT 1),
    'prices', CASE WHEN public.feature_on('scan_offer_prices') THEN (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.amount_paise) FROM public.scan_offer_prices AS p) END,
    'courses', (SELECT coalesce(jsonb_agg(DISTINCT public.certificate_course(c.recipient_data)) FILTER (WHERE public.certificate_course(c.recipient_data) IS NOT NULL), '[]'::jsonb) FROM public.certificates AS c WHERE c.organization_id = w.id AND c.status <> 'draft'),
    'offers', coalesce((SELECT jsonb_agg((to_jsonb(o) - 'organization_id') || jsonb_build_object(
        'shown', (SELECT count(*) FROM public.scan_offer_events AS e WHERE e.offer_id = o.id AND e.event = 'shown'),
        'pressed', (SELECT count(*) FROM public.scan_offer_events AS e WHERE e.offer_id = o.id AND e.event = 'pressed'),
        'leads', (SELECT count(*) FROM public.scan_leads AS l WHERE l.offer_id = o.id)) ORDER BY o.created_at DESC) FROM public.scan_offers AS o WHERE o.organization_id = w.id), '[]'::jsonb))
  FROM public.organizations AS w WHERE w.id = _organization_id AND public.is_org_admin(auth.uid(), w.id);
$$;
CREATE FUNCTION public.list_scan_leads(_organization_id uuid, _offer_id uuid DEFAULT NULL, _status text DEFAULT NULL, _before timestamptz DEFAULT NULL)
RETURNS TABLE(id uuid, created_at timestamptz, name text, phone text, status text, doubtful boolean, offer_id uuid, headline text, consent text, serial_number text, batch text, course text, history jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT l.id, l.created_at, l.name, l.phone, l.status, l.doubtful, o.id, coalesce(o.headline, 'Request to renew'), l.consent, c.serial_number, b.name, public.certificate_course(c.recipient_data),
    (SELECT jsonb_agg(jsonb_build_object('status', h.status, 'at', h.created_at) ORDER BY h.id) FROM public.scan_lead_changes AS h WHERE h.lead_id = l.id)
  FROM public.scan_leads AS l LEFT JOIN public.scan_offers AS o ON o.id = l.offer_id
  LEFT JOIN public.certificates AS c ON c.id = l.certificate_id LEFT JOIN public.certificate_batches AS b ON b.id = c.batch_id
  WHERE l.organization_id = _organization_id AND public.is_org_admin(auth.uid(), _organization_id)
    AND (_offer_id IS NULL OR l.offer_id = _offer_id) AND (_status IS NULL OR l.status = _status) AND (_before IS NULL OR l.created_at < _before)
  ORDER BY l.created_at DESC, l.id LIMIT 500;
$$;
CREATE FUNCTION public.set_scan_lead_status(_id uuid, _status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF _status IS NULL OR _status NOT IN ('new', 'contacted', 'admitted', 'not_interested') THEN RAISE EXCEPTION 'Choose a status' USING ERRCODE = 'PT400'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.scan_leads AS l WHERE l.id = _id AND public.is_org_admin(auth.uid(), l.organization_id)) THEN RAISE EXCEPTION 'Enquiry unavailable' USING ERRCODE = '42501'; END IF;
  UPDATE public.scan_leads SET status = _status WHERE id = _id AND status <> _status;
  IF FOUND THEN INSERT INTO public.scan_lead_changes (lead_id, status, actor_id) VALUES (_id, _status, auth.uid()); END IF;
END;
$$;
CREATE FUNCTION public.clear_old_leads()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE cleared integer;
BEGIN
  UPDATE public.scan_leads SET name = 'Removed', phone = 'Removed', visitor = NULL, anonymised_at = now()
  WHERE anonymised_at IS NULL AND created_at < now() - interval '24 months';
  GET DIAGNOSTICS cleared = ROW_COUNT;
  RETURN cleared;
END;
$$;

CREATE FUNCTION public.report_scan_offer(_certificate_id uuid, _offer_id uuid, _reason text, _detail text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  o public.scan_offers := public.find_scan_offer(_certificate_id);
  who text := public.visitor_key(_offer_id, NULL);
BEGIN
  IF o.id IS NULL OR o.id IS DISTINCT FROM _offer_id THEN RAISE EXCEPTION 'This offer has ended' USING ERRCODE = 'PT409'; END IF;
  IF _reason IS NULL OR _reason NOT IN ('false_promise', 'not_a_course', 'offensive', 'pretends_to_be_someone', 'other') OR char_length(_detail) > 500 THEN RAISE EXCEPTION 'Choose what is wrong' USING ERRCODE = 'PT400'; END IF;
  -- One person counts once, and one offer needs only so many reports to be looked at.
  IF EXISTS (SELECT 1 FROM public.scan_offer_reports AS r WHERE r.offer_id = o.id AND r.visitor = who AND r.resolved_at IS NULL)
    OR (SELECT count(*) FROM public.scan_offer_reports AS r WHERE r.offer_id = o.id AND r.resolved_at IS NULL) >= 50 THEN RETURN; END IF;
  INSERT INTO public.scan_offer_reports (offer_id, reason, detail, visitor) VALUES (o.id, _reason, nullif(btrim(_detail), ''), who);
END;
$$;
CREATE FUNCTION public.support_offer_queue()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.require_support();
  RETURN coalesce((SELECT jsonb_agg(q.item ORDER BY q.updated_at) FROM (
    SELECT o.updated_at, to_jsonb(o) || jsonb_build_object('org_name', w.name, 'removed_before', (SELECT count(*) FROM public.scan_offers AS x WHERE x.organization_id = o.organization_id AND x.status = 'removed'),
      'reports', (SELECT coalesce(jsonb_agg(jsonb_build_object('reason', r.reason, 'detail', r.detail)), '[]'::jsonb) FROM public.scan_offer_reports AS r WHERE r.offer_id = o.id AND r.resolved_at IS NULL)) AS item
    FROM public.scan_offers AS o JOIN public.organizations AS w ON w.id = o.organization_id
    WHERE o.status = 'review' OR (o.status = 'removed' AND o.appeal IS NOT NULL) OR EXISTS (SELECT 1 FROM public.scan_offer_reports AS r WHERE r.offer_id = o.id AND r.resolved_at IS NULL)
    ORDER BY o.updated_at LIMIT 50) AS q), '[]'::jsonb);
END;
$$;
CREATE FUNCTION public.support_decide_offer(_id uuid, _allow boolean, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := public.require_support();
  offer public.scan_offers;
BEGIN
  SELECT * INTO offer FROM public.scan_offers WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Offer unavailable' USING ERRCODE = 'PT404'; END IF;
  INSERT INTO public.support_actions (actor_id, organization_id, action, detail, reason)
  VALUES (actor, offer.organization_id, CASE WHEN _allow THEN 'allow_offer' ELSE 'remove_offer' END, jsonb_build_object('offer', _id, 'headline', offer.headline), _reason);
  UPDATE public.scan_offer_reports SET resolved_at = now() WHERE offer_id = _id AND resolved_at IS NULL;
  IF _allow THEN
    UPDATE public.scan_offers SET status = CASE WHEN status IN ('review', 'removed') THEN 'live' ELSE status END, removed_reason = NULL, appeal = NULL,
      published_at = coalesce(published_at, now()), updated_at = now() WHERE id = _id;
    IF offer.status IN ('review', 'removed') THEN INSERT INTO public.scan_offer_events (organization_id, offer_id, event) VALUES (offer.organization_id, _id, 'published'); END IF;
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
CREATE FUNCTION public.support_unblock_offers(_organization_id uuid, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := public.require_support();
BEGIN
  UPDATE public.organizations SET offers_blocked_at = NULL WHERE id = _organization_id AND offers_blocked_at IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Offers are not blocked for this organisation' USING ERRCODE = 'PT409'; END IF;
  INSERT INTO public.support_actions (actor_id, organization_id, action, reason) VALUES (actor, _organization_id, 'unblock_offers', _reason);
END;
$$;

-- Buying a period. The amount comes from the price table, never from the page.
CREATE FUNCTION public.create_scan_offer_order(_organization_id uuid, _level text, _days integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  price integer;
  made public.scan_offer_orders;
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.require_feature('scan_offers'); PERFORM public.require_feature('scan_offer_prices');
  SELECT p.amount_paise INTO price FROM public.scan_offer_prices AS p WHERE p.level = _level AND p.days = _days;
  IF price IS NULL THEN RAISE EXCEPTION 'Choose one of the listed periods' USING ERRCODE = 'PT400'; END IF;
  INSERT INTO public.scan_offer_orders (organization_id, account_id, level, days, amount_paise) VALUES (_organization_id, auth.uid(), _level, _days, price) RETURNING * INTO made;
  RETURN jsonb_build_object('id', made.id, 'amount_paise', made.amount_paise);
END;
$$;
CREATE FUNCTION public.link_scan_offer_order(_id uuid, _provider_order_id text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  WITH linked AS (UPDATE public.scan_offer_orders SET provider_order_id = _provider_order_id WHERE id = _id AND provider_order_id IS NULL RETURNING 1)
  SELECT EXISTS (SELECT 1 FROM linked);
$$;
-- NULL when the order is not one of these, so the payment code can try the other kind.
CREATE FUNCTION public.settle_scan_offer_order(_provider_order_id text, _provider_payment_id text, _amount_paise integer)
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
    -- Renewing early adds to the end of the same level. It never takes days away.
    SELECT greatest(now(), coalesce(max(p.ends_at), now())) INTO starts FROM public.scan_offer_periods AS p
    WHERE p.organization_id = bought.organization_id AND p.level = bought.level AND p.source = 'paid';
    INSERT INTO public.scan_offer_periods (organization_id, source, level, starts_at, ends_at, order_id)
    VALUES (bought.organization_id, 'paid', bought.level, starts, starts + make_interval(days => bought.days), bought.id);
  ELSIF bought.provider_payment_id <> _provider_payment_id THEN RAISE EXCEPTION 'This order was already paid by another payment' USING ERRCODE = 'PT409';
  END IF;
  RETURN (SELECT p.ends_at FROM public.scan_offer_periods AS p WHERE p.order_id = bought.id);
END;
$$;

REVOKE ALL ON FUNCTION public.guard_offer_block(), public.certificate_course(jsonb), public.offer_problem(text), public.scan_offer_limit(uuid), public.start_offer_trial(uuid),
  public.save_scan_offer(uuid, jsonb, uuid), public.offer_needs_review(uuid, uuid), public.set_scan_offer_status(uuid, boolean), public.appeal_scan_offer(uuid, text),
  public.find_scan_offer(uuid), public.offer_variant(public.scan_offers, uuid), public.get_scan_offer(uuid), public.log_scan_offer(uuid, text, uuid),
  public.add_scan_lead(uuid, uuid, uuid, text, text, text, text, text, text), public.submit_scan_lead(uuid, uuid, text, text, text, text), public.list_scan_offers(uuid), public.list_scan_leads(uuid, uuid, text, timestamptz),
  public.set_scan_lead_status(uuid, text), public.clear_old_leads(), public.report_scan_offer(uuid, uuid, text, text), public.support_offer_queue(),
  public.support_decide_offer(uuid, boolean, text), public.support_unblock_offers(uuid, text), public.create_scan_offer_order(uuid, text, integer),
  public.link_scan_offer_order(uuid, text), public.settle_scan_offer_order(text, text, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_scan_offer(uuid), public.log_scan_offer(uuid, text, uuid), public.submit_scan_lead(uuid, uuid, text, text, text, text),
  public.report_scan_offer(uuid, uuid, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_offer_trial(uuid), public.save_scan_offer(uuid, jsonb, uuid), public.set_scan_offer_status(uuid, boolean),
  public.appeal_scan_offer(uuid, text), public.list_scan_offers(uuid), public.list_scan_leads(uuid, uuid, text, timestamptz), public.set_scan_lead_status(uuid, text),
  public.support_offer_queue(), public.support_decide_offer(uuid, boolean, text), public.support_unblock_offers(uuid, text),
  public.create_scan_offer_order(uuid, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.clear_old_leads(), public.link_scan_offer_order(uuid, text), public.settle_scan_offer_order(text, text, integer) TO service_role;
