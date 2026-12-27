-- Verification shows the issuer name printed on the certificate, which is saved with its
-- batch. Renaming the workspace only affects certificates issued afterwards. Certificates
-- without a saved design still show the workspace name.
CREATE OR REPLACE FUNCTION public.get_org_branding_for_certificate(_cert_id uuid)
RETURNS TABLE(org_name text, org_logo_url text, verification_fields text[])
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(
      nullif(btrim(d.render_config->>'organizationName'), ''),
      nullif(btrim(b.render_config->>'organizationName'), ''),
      o.name
    ), o.logo_url, coalesce(c.verification_fields, t.verification_fields)
  FROM public.certificates AS c
  JOIN public.organizations AS o ON o.id = c.organization_id
  JOIN public.templates AS t ON t.id = c.template_id
  LEFT JOIN public.certificate_batches AS b ON b.id = c.batch_id
  LEFT JOIN public.certificate_batch_designs AS d ON d.batch_id = c.batch_id AND d.template_id = c.template_id
  WHERE c.id = _cert_id AND c.status <> 'draft';
$$;
