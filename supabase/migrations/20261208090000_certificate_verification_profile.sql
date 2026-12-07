ALTER TABLE public.organizations
  ADD COLUMN brand_primary_color text CHECK (brand_primary_color ~ '^#[0-9a-fA-F]{6}$'),
  ADD COLUMN brand_accent_color text CHECK (brand_accent_color ~ '^#[0-9a-fA-F]{6}$'),
  ADD COLUMN verification_description text CHECK (char_length(verification_description) BETWEEN 1 AND 500),
  ADD COLUMN verification_cta_label text,
  ADD COLUMN verification_cta_url text,
  ADD CONSTRAINT organizations_verification_cta_check CHECK (
    (verification_cta_label IS NULL AND verification_cta_url IS NULL)
    OR (
      verification_cta_label IS NOT NULL AND verification_cta_url IS NOT NULL
      AND char_length(btrim(verification_cta_label)) BETWEEN 1 AND 80
      AND char_length(verification_cta_url) <= 2048
      AND verification_cta_url ~* '^https://[a-z0-9.-]+(:[0-9]{1,5})?([/?#][^[:space:][:cntrl:]]*)?$'
    )
  );

ALTER TABLE public.certificate_verifications
  ADD COLUMN event_type text NOT NULL DEFAULT 'verification'
    CHECK (event_type IN ('verification', 'issuer_cta_click'));

CREATE FUNCTION public.get_certificate_verification_page(_token text)
RETURNS TABLE (
  id uuid,
  serial_number text,
  recipient_name text,
  recipient_data jsonb,
  status text,
  issued_at timestamptz,
  organization_id uuid,
  org_name text,
  org_logo_url text,
  verification_fields text[],
  brand_primary_color text,
  brand_accent_color text,
  verification_description text,
  verification_cta_label text,
  verification_cta_url text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.id, c.serial_number, c.recipient_name, c.recipient_data,
    c.status, c.issued_at, c.organization_id,
    b.org_name, b.org_logo_url, b.verification_fields,
    o.brand_primary_color, o.brand_accent_color, o.verification_description,
    CASE WHEN c.status = 'active' THEN o.verification_cta_label END,
    CASE WHEN c.status = 'active' THEN o.verification_cta_url END
  FROM public.verify_certificate_by_token(_token) AS c
  CROSS JOIN LATERAL public.get_org_branding_for_certificate(c.id) AS b
  JOIN public.organizations AS o ON o.id = c.organization_id;
$$;

CREATE FUNCTION public.log_certificate_verification_cta(_token text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.certificate_verifications (certificate_id, event_type)
  SELECT c.id, 'issuer_cta_click'
  FROM public.get_certificate_verification_page(_token) AS c
  WHERE c.status = 'active' AND c.verification_cta_url IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION public.get_certificate_verification_page(text),
  public.log_certificate_verification_cta(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_certificate_verification_page(text),
  public.log_certificate_verification_cta(text) TO anon, authenticated;
