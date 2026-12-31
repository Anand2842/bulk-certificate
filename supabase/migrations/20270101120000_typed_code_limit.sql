-- The limit on typed codes, tightened. It stays at 60 wrong codes in ten minutes from one network.
--   A QR code that finds nothing no longer counts as a wrong typed code, so scans can never use the limit up.
--   A typed code sent as a GET request is refused. GET runs read-only, so its misses could not be counted.
--   Attempts turned away after the limit are logged too. An error would undo the log, so the reply is an empty 429.

ALTER TABLE public.code_lookup_misses ADD COLUMN held integer NOT NULL DEFAULT 0; -- turned away after the limit
COMMENT ON TABLE public.code_lookup_misses IS 'Wrong typed codes and attempts turned away, for each network and minute. Kept for 30 days. The network is a one-way code.';

-- A QR code holds 32 hex digits, or print- and a UUID. Anything else was typed.
CREATE FUNCTION public.is_typed_code(_token text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT coalesce(_token !~ '^([0-9a-f]{32}|print-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$', true);
$$;

-- True when this typed code must wait. The reply is then a 429 with nothing in it, whether the code is right or wrong.
CREATE FUNCTION public.hold_code_lookup(_token text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE network text;
BEGIN
  IF NOT public.is_typed_code(_token) THEN RETURN false; END IF;
  IF current_setting('transaction_read_only') = 'on' THEN RAISE EXCEPTION 'Use POST' USING ERRCODE = 'PT405'; END IF;
  network := public.request_network();
  IF coalesce((SELECT sum(m.misses) FROM public.code_lookup_misses AS m
      WHERE m.network_hash = network AND m.slot > now() - interval '10 minutes'), 0) < 60 THEN RETURN false; END IF;
  -- Counted apart from the misses, so trying again does not make the wait longer.
  INSERT INTO public.code_lookup_misses AS m (network_hash, slot, misses, held) VALUES (network, date_trunc('minute', now()), 0, 1)
  ON CONFLICT (network_hash, slot) DO UPDATE SET held = m.held + 1;
  PERFORM set_config('response.status', '429', true);
  RETURN true;
END;
$$;

DROP FUNCTION public.note_code_miss();
CREATE FUNCTION public.note_code_miss(_token text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE network text := public.request_network();
BEGIN
  IF network IS NULL OR NOT public.is_typed_code(_token) THEN RETURN; END IF;
  INSERT INTO public.code_lookup_misses AS m (network_hash, slot) VALUES (network, date_trunc('minute', now()))
  ON CONFLICT (network_hash, slot) DO UPDATE SET misses = m.misses + 1;
  DELETE FROM public.code_lookup_misses WHERE slot < now() - interval '30 days';
END;
$$;

-- The two lookups are as before, with the new limit.
CREATE OR REPLACE FUNCTION public.get_certificate_verification_page(_token text)
RETURNS TABLE(id uuid, serial_number text, recipient_name text, recipient_data jsonb, status text, issued_at timestamptz, organization_id uuid, valid_until timestamptz,
  org_name text, org_logo_url text, verification_fields text[], brand_primary_color text, brand_accent_color text, verification_description text,
  verification_cta_label text, verification_cta_url text, show_qertiva boolean, language text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF public.hold_code_lookup(_token) THEN RETURN; END IF;
  RETURN QUERY SELECT c.id, c.serial_number, c.recipient_name, c.recipient_data,
    c.status, c.issued_at, c.organization_id, c.valid_until,
    b.org_name, b.org_logo_url, b.verification_fields,
    o.brand_primary_color, o.brand_accent_color, o.verification_description,
    CASE WHEN c.status = 'active' THEN o.verification_cta_label END,
    CASE WHEN c.status = 'active' THEN o.verification_cta_url END,
    NOT public.has_growth_plan(c.organization_id),
    (SELECT x.language FROM public.certificates AS x WHERE x.id = c.id)
  FROM public.verify_certificate_by_token(_token) AS c
  CROSS JOIN LATERAL public.get_org_branding_for_certificate(c.id) AS b
  JOIN public.organizations AS o ON o.id = c.organization_id;
  IF NOT FOUND THEN PERFORM public.note_code_miss(_token); END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_print_certificate(_token text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
  IF public.hold_code_lookup(_token) THEN RETURN NULL; END IF;
  result := public.find_print_certificate(_token);
  IF result IS NULL THEN PERFORM public.note_code_miss(_token); END IF;
  RETURN result;
END;
$$;
DROP FUNCTION public.check_code_lookup(text);

-- As before, but GET is refused before the code is looked up. The two kinds of refusal showed whether a code exists.
CREATE OR REPLACE FUNCTION public.log_certificate_verification(_token text, _user_agent text, _typed boolean DEFAULT NULL, _city text DEFAULT NULL, _region text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  digital uuid;
  printed uuid;
  result text;
BEGIN
  IF current_setting('transaction_read_only') = 'on' THEN RAISE EXCEPTION 'Use POST' USING ERRCODE = 'PT405'; END IF;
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

REVOKE ALL ON FUNCTION public.is_typed_code(text), public.hold_code_lookup(text), public.note_code_miss(text)
  FROM PUBLIC, anon, authenticated, service_role;
