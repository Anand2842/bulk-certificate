-- 1. Where a certificate was shared, and how it was checked.
ALTER TABLE public.certificate_verifications
  ADD COLUMN platform text CHECK (platform IN ('linkedin_post', 'linkedin_profile', 'whatsapp', 'instagram_story', 'instagram_post', 'facebook', 'x', 'telegram', 'other')),
  ADD COLUMN typed boolean, -- true: the code was typed. false: the QR code or a link was used
  ADD COLUMN device text CHECK (device IN ('phone', 'tablet', 'computer', 'other')),
  ADD COLUMN city text CHECK (char_length(city) <= 60),
  ADD COLUMN region text CHECK (char_length(region) <= 60),
  ADD COLUMN visitor text; -- the same for one person and one certificate only, so nobody can be followed between certificates

CREATE FUNCTION public.device_class(_user_agent text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN coalesce(_user_agent, '') = '' OR _user_agent ~* 'bot|crawl|spider|preview|facebookexternalhit|whatsapp/|curl|python' THEN 'other'
    WHEN _user_agent ~* 'ipad|tablet' OR (_user_agent ~* 'android' AND _user_agent !~* 'mobile') THEN 'tablet'
    WHEN _user_agent ~* 'mobi|iphone|android' THEN 'phone' WHEN _user_agent ~* 'windows|macintosh|linux|cros' THEN 'computer' ELSE 'other' END;
$$;
CREATE FUNCTION public.visitor_key(_subject uuid, _user_agent text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN n.network IS NOT NULL THEN left(encode(sha256(convert_to(n.network || coalesce(_user_agent, '') || _subject::text, 'UTF8')), 'hex'), 24) END
  FROM (SELECT public.request_network() AS network) AS n;
$$;

-- As before, plus how the check was made. Older pages send only the first two values.
DROP FUNCTION public.log_certificate_verification(text, text);
CREATE FUNCTION public.log_certificate_verification(_token text, _user_agent text, _typed boolean DEFAULT NULL, _city text DEFAULT NULL, _region text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  digital uuid;
  printed uuid;
  result text;
BEGIN
  SELECT c.id, CASE c.status WHEN 'active' THEN 'valid' ELSE c.status END INTO digital, result
  FROM public.verify_certificate_by_token(_token) AS c;
  IF digital IS NULL THEN
    SELECT i.id, CASE WHEN i.status <> 'active' THEN i.status WHEN i.valid_until <= now() THEN 'ended' ELSE 'valid' END
    INTO printed, result FROM public.print_issuances AS i
    WHERE i.verification_token = _token OR i.serial_number = _token LIMIT 1;
  END IF;
  IF digital IS NULL AND printed IS NULL THEN
    result := 'not_found';
    IF (SELECT count(*) FROM (SELECT 1 FROM public.certificate_verifications AS v
      WHERE v.outcome = 'not_found' AND v.verified_at > now() - interval '1 minute' LIMIT 300) AS recent) >= 300 THEN RETURN; END IF;
  ELSIF (SELECT count(*) FROM (SELECT 1 FROM public.certificate_verifications AS v
      WHERE (v.certificate_id = digital OR v.print_issuance_id = printed)
        AND v.verified_at > now() - interval '1 minute' LIMIT 60) AS recent) >= 60 THEN RETURN;
  END IF;
  INSERT INTO public.certificate_verifications (certificate_id, print_issuance_id, outcome, user_agent, typed, device, city, region, visitor)
  VALUES (digital, printed, result, left(_user_agent, 512), _typed, public.device_class(_user_agent),
    nullif(left(btrim(_city), 60), ''), nullif(left(btrim(_region), 60), ''),
    -- Counting visitors waits for the privacy policy, like the offers do.
    CASE WHEN result <> 'not_found' AND public.feature_on('scan_offers') THEN public.visitor_key(coalesce(digital, printed), _user_agent) END);
END;
$$;

CREATE FUNCTION public.log_recipient_share(_token uuid, _platform text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.certificate_verifications (certificate_id, event_type, platform)
  SELECT c.id, CASE WHEN _platform = 'linkedin_profile' THEN 'linkedin' ELSE 'share' END, _platform FROM public.certificates AS c
  WHERE c.recipient_token = _token AND c.status = 'active'
    AND _platform IN ('linkedin_post', 'linkedin_profile', 'whatsapp', 'instagram_story', 'instagram_post', 'facebook', 'x', 'telegram', 'other')
    AND (SELECT count(*) FROM (SELECT 1 FROM public.certificate_verifications AS v
      WHERE v.certificate_id = c.id AND v.verified_at > now() - interval '1 minute' LIMIT 60) AS recent) < 60;
$$;

-- After 13 months a check still counts, but nothing about the person who made it is kept.
CREATE FUNCTION public.clear_old_scan_details()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE cleared integer;
BEGIN
  UPDATE public.certificate_verifications SET user_agent = NULL, city = NULL, region = NULL, visitor = NULL
  WHERE id IN (SELECT v.id FROM public.certificate_verifications AS v WHERE v.verified_at < now() - interval '13 months'
    AND (v.user_agent IS NOT NULL OR v.city IS NOT NULL OR v.region IS NOT NULL OR v.visitor IS NOT NULL) LIMIT 5000);
  GET DIAGNOSTICS cleared = ROW_COUNT;
  RETURN cleared;
END;
$$;

-- 2. A correction fixes a spelling. It cannot turn one person's certificate into another's.
CREATE FUNCTION public.letters_apart(_a text, _b text)
RETURNS integer LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  above integer[] := ARRAY(SELECT generate_series(0, char_length(_b)));
  here integer[];
BEGIN
  FOR i IN 1..char_length(_a) LOOP
    here := ARRAY[i];
    FOR j IN 1..char_length(_b) LOOP
      here := here || least(above[j + 1] + 1, here[j] + 1, above[j] + CASE WHEN substr(_a, i, 1) = substr(_b, j, 1) THEN 0 ELSE 1 END);
    END LOOP;
    above := here;
  END LOOP;
  RETURN above[char_length(_b) + 1];
END;
$$;
CREATE FUNCTION public.similar_word(_a text, _b text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT public.letters_apart(w.short, w.long) * 2 < char_length(w.long)
    -- Mohd and Mohammed, Ram and Raman: the short form is the long one with letters left out.
    OR (char_length(w.short) >= 2 AND left(w.short, 1) = left(w.long, 1)
      AND w.long LIKE regexp_replace(w.short, '(.)', '\1%', 'g'))
  FROM (SELECT CASE WHEN char_length(_a) <= char_length(_b) THEN _a ELSE _b END AS short,
    CASE WHEN char_length(_a) <= char_length(_b) THEN _b ELSE _a END AS long) AS w;
$$;
CREATE FUNCTION public.name_words(_name text)
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT coalesce(array_agg(w.word ORDER BY w.at), '{}') FROM regexp_split_to_table(lower(normalize(_name, NFKC)), '[[:space:].,()''’%_\\-]+') WITH ORDINALITY AS w(word, at)
  WHERE char_length(w.word) > 1 AND w.word NOT IN ('mr', 'mrs', 'ms', 'dr', 'prof', 'shri', 'smt', 'kumari');
$$;
CREATE FUNCTION public.same_person(_old text, _new text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  WITH names AS (SELECT public.name_words(_old) AS a, public.name_words(_new) AS b)
  SELECT CASE
    -- Two scripts cannot be compared letter by letter. The change is still recorded and limited to three.
    WHEN (_old ~ '[a-zA-Z]') <> (_new ~ '[a-zA-Z]') THEN true
    WHEN cardinality(n.a) = 0 OR cardinality(n.b) = 0 THEN true
    -- A surname can change on marriage and is shared by a family, so the first name decides. Word order can differ.
    WHEN n.a[1] = ANY (n.b) OR (cardinality(n.b) > 1 AND n.b[1] = ANY (n.a)) THEN true
    WHEN NOT (EXISTS (SELECT 1 FROM unnest(n.b) AS w WHERE public.similar_word(n.a[1], w))
      OR EXISTS (SELECT 1 FROM unnest(n.a) AS w WHERE public.similar_word(n.b[1], w))) THEN false
    -- Sunita and Anita are close enough to be a typing mistake, so another word has to agree as well.
    WHEN cardinality(n.a) = 1 OR cardinality(n.b) = 1 THEN true
    ELSE (SELECT count(*) FROM unnest(n.a) AS w WHERE EXISTS (SELECT 1 FROM unnest(n.b) AS v WHERE public.similar_word(w, v))) >= 2 END
  FROM names AS n;
$$;
CREATE FUNCTION public.guard_corrected_name()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF public.feature_on('identity_check') AND NOT public.same_person(NEW.previous_name, NEW.new_name) THEN
    RAISE EXCEPTION 'This looks like a different person. Revoke this certificate and issue a new one.' USING ERRCODE = 'PT409';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_corrected_name BEFORE INSERT ON public.certificate_lifecycle_events
FOR EACH ROW WHEN (NEW.action = 'corrected') EXECUTE FUNCTION public.guard_corrected_name();

-- 3. A request for a correction gets an answer, and the recipient hears it.
ALTER TABLE public.certificate_reports
  ADD COLUMN requested_name text CHECK (char_length(requested_name) BETWEEN 1 AND 200),
  ADD COLUMN outcome text CHECK (outcome IN ('approved', 'declined')),
  ADD COLUMN reply text CHECK (char_length(reply) <= 500);
CREATE FUNCTION public.notify_correction_request()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.queue_issuer_email(NEW.organization_id, 'correction_request', 'request:' || NEW.id,
    (SELECT jsonb_build_object('code', c.serial_number) FROM public.certificates AS c WHERE c.id = NEW.certificate_id));
  RETURN NULL;
END;
$$;
CREATE TRIGGER notify_correction_request AFTER INSERT ON public.certificate_reports
FOR EACH ROW EXECUTE FUNCTION public.notify_correction_request();

CREATE FUNCTION public.request_correction(_token uuid, _name text, _message text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  wanted text := nullif(btrim(_name, E' \t\n\r'), '');
  note text := coalesce(nullif(btrim(_message, E' \t\n\r'), ''), CASE WHEN wanted IS NOT NULL THEN 'Correct my name' END);
BEGIN
  IF char_length(wanted) > 200 THEN RAISE EXCEPTION 'Enter a name of 1 to 200 characters' USING ERRCODE = 'PT400'; END IF;
  PERFORM public.report_wrong_details(_token, note);
  UPDATE public.certificate_reports SET requested_name = wanted WHERE id = (SELECT r.id FROM public.certificate_reports AS r
    JOIN public.certificates AS c ON c.id = r.certificate_id WHERE c.recipient_token = _token AND r.resolved_at IS NULL
    ORDER BY r.created_at DESC, r.ctid DESC LIMIT 1);
END;
$$;
DROP FUNCTION public.list_certificate_reports(uuid);
CREATE FUNCTION public.list_certificate_reports(_organization_id uuid)
RETURNS TABLE(id uuid, message text, created_at timestamptz, certificate_id uuid, template_id uuid,
  recipient_name text, serial_number text, recipient_email text, recipient_phone text, requested_name text, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT r.id, r.message, r.created_at, c.id, c.template_id, c.recipient_name, c.serial_number, c.recipient_email, c.recipient_phone, r.requested_name, c.status
  FROM public.certificate_reports AS r JOIN public.certificates AS c ON c.id = r.certificate_id
  WHERE r.organization_id = _organization_id AND r.resolved_at IS NULL AND public.is_org_admin(auth.uid(), _organization_id)
  ORDER BY r.created_at LIMIT 50;
$$;
-- The answer is saved even when the email cannot be queued. Returns whether the recipient will be told.
CREATE FUNCTION public.answer_certificate_report(_report_id uuid, _approve boolean, _name text, _reply text, _request_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  report public.certificate_reports;
  certificate public.certificates;
  note text := nullif(btrim(_reply, E' \t\n\r'), '');
BEGIN
  SELECT r.* INTO report FROM public.certificate_reports AS r
  WHERE r.id = _report_id AND r.resolved_at IS NULL AND public.is_org_admin(auth.uid(), r.organization_id) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Message unavailable' USING ERRCODE = '42501'; END IF;
  IF NOT _approve AND note IS NULL THEN RAISE EXCEPTION 'Tell the recipient why' USING ERRCODE = 'PT400'; END IF;
  IF _approve THEN PERFORM public.correct_certificate_name(report.certificate_id, _name, 'Requested by the recipient: ' || left(report.message, 460), _request_id); END IF;
  UPDATE public.certificate_reports SET resolved_at = now(), resolved_by = auth.uid(), reply = note,
    outcome = CASE WHEN _approve THEN 'approved' ELSE 'declined' END WHERE id = report.id;

  SELECT * INTO certificate FROM public.certificates WHERE id = report.certificate_id;
  IF certificate.status <> 'active' OR NOT coalesce(public.valid_email_address(btrim(certificate.recipient_email)), false)
    OR public.email_stopped(certificate.organization_id, certificate.recipient_email) THEN RETURN false; END IF;
  BEGIN
    INSERT INTO public.certificate_emails (certificate_id, organization_id, batch_id, email, kind, note, created_at)
    VALUES (certificate.id, certificate.organization_id, certificate.batch_id, btrim(certificate.recipient_email),
      CASE WHEN _approve THEN 'certificate' ELSE 'request_declined' END, note, clock_timestamp());
  EXCEPTION WHEN SQLSTATE 'PT409' OR SQLSTATE 'PT403' OR SQLSTATE 'PT429' OR unique_violation THEN RETURN false; -- over the free email limit
  END;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.device_class(text), public.visitor_key(uuid, text), public.log_certificate_verification(text, text, boolean, text, text),
  public.log_recipient_share(uuid, text), public.clear_old_scan_details(), public.letters_apart(text, text), public.similar_word(text, text),
  public.name_words(text), public.same_person(text, text), public.guard_corrected_name(), public.notify_correction_request(),
  public.request_correction(uuid, text, text), public.list_certificate_reports(uuid),
  public.answer_certificate_report(uuid, boolean, text, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.log_certificate_verification(text, text, boolean, text, text), public.log_recipient_share(uuid, text),
  public.request_correction(uuid, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_certificate_reports(uuid), public.answer_certificate_report(uuid, boolean, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.clear_old_scan_details() TO service_role;
