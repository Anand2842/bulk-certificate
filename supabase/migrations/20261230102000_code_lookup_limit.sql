-- Typed codes that match nothing are counted for each network. After 60 in ten minutes, that
-- network has to wait before typing more codes. QR codes carry a separate 128-bit token and are
-- never held back, so a crowd scanning at an event on one connection is not affected.
CREATE TABLE public.code_lookup_misses (
  network_hash text NOT NULL,
  slot timestamptz NOT NULL,
  misses integer NOT NULL DEFAULT 1,
  PRIMARY KEY (network_hash, slot)
);
CREATE INDEX code_lookup_misses_slot_idx ON public.code_lookup_misses(slot);
ALTER TABLE public.code_lookup_misses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.code_lookup_misses FROM PUBLIC, anon, authenticated, service_role;

-- The caller's network, salted and hashed the same way as at sign-up. The address is not kept.
CREATE FUNCTION public.request_network()
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  headers jsonb := nullif(current_setting('request.headers', true), '')::jsonb;
  address inet;
BEGIN
  BEGIN
    address := nullif(btrim(coalesce(headers->>'cf-connecting-ip', split_part(headers->>'x-forwarded-for', ',', 1))), '')::inet;
  EXCEPTION WHEN invalid_text_representation THEN RETURN NULL;
  END;
  IF address IS NULL THEN RETURN NULL; END IF;
  IF family(address) = 6 THEN address := network(set_masklen(address, 64)); END IF;
  RETURN (SELECT encode(sha256(convert_to(s.signup_salt::text || host(address), 'UTF8')), 'hex') FROM public.product_settings AS s);
END;
$$;

CREATE FUNCTION public.check_code_lookup(_token text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- Tokens from a QR code: 32 hex digits, or print- and a UUID.
  IF _token ~ '^([0-9a-f]{32}|print-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$' THEN RETURN; END IF;
  IF (SELECT sum(m.misses) FROM public.code_lookup_misses AS m
      WHERE m.network_hash = public.request_network() AND m.slot > now() - interval '10 minutes') >= 60 THEN
    RAISE EXCEPTION 'Too many codes that do not match. Try again in ten minutes, or scan the QR code.' USING ERRCODE = 'PT429';
  END IF;
END;
$$;

CREATE FUNCTION public.note_code_miss()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE network text := public.request_network();
BEGIN
  IF network IS NULL THEN RETURN; END IF;
  INSERT INTO public.code_lookup_misses AS m (network_hash, slot) VALUES (network, date_trunc('minute', now()))
  ON CONFLICT (network_hash, slot) DO UPDATE SET misses = m.misses + 1;
  DELETE FROM public.code_lookup_misses WHERE slot < now() - interval '1 day';
END;
$$;

-- Only the verification page function calls this one. Left open, it would be a way round the limit.
REVOKE EXECUTE ON FUNCTION public.verify_certificate_by_token(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_certificate_verification_page(_token text)
RETURNS TABLE (
  id uuid, serial_number text, recipient_name text, recipient_data jsonb,
  status text, issued_at timestamptz, organization_id uuid, valid_until timestamptz,
  org_name text, org_logo_url text, verification_fields text[],
  brand_primary_color text, brand_accent_color text, verification_description text,
  verification_cta_label text, verification_cta_url text
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.check_code_lookup(_token);
  RETURN QUERY SELECT c.id, c.serial_number, c.recipient_name, c.recipient_data,
    c.status, c.issued_at, c.organization_id, c.valid_until,
    b.org_name, b.org_logo_url, b.verification_fields,
    o.brand_primary_color, o.brand_accent_color, o.verification_description,
    CASE WHEN c.status = 'active' THEN o.verification_cta_label END,
    CASE WHEN c.status = 'active' THEN o.verification_cta_url END
  FROM public.verify_certificate_by_token(_token) AS c
  CROSS JOIN LATERAL public.get_org_branding_for_certificate(c.id) AS b
  JOIN public.organizations AS o ON o.id = c.organization_id;
  IF NOT FOUND THEN PERFORM public.note_code_miss(); END IF;
END;
$$;

-- The query is unchanged from 20261228100000, moved so that the limit can wrap it.
ALTER FUNCTION public.verify_print_certificate(text) RENAME TO find_print_certificate;
REVOKE ALL ON FUNCTION public.find_print_certificate(text) FROM PUBLIC, anon, authenticated, service_role;
CREATE FUNCTION public.verify_print_certificate(_token text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
  PERFORM public.check_code_lookup(_token);
  result := public.find_print_certificate(_token);
  IF result IS NULL THEN PERFORM public.note_code_miss(); END IF;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.request_network(), public.check_code_lookup(text), public.note_code_miss(),
  public.verify_print_certificate(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.verify_print_certificate(text) TO anon, authenticated;
