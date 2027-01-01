-- Bengali and Bhojpuri join the languages a certificate can carry. Nothing shows in them until a native speaker signs them off in the app.
ALTER TABLE public.organizations DROP CONSTRAINT organizations_language_check,
  ADD CONSTRAINT organizations_language_check CHECK (language IN ('en', 'hi', 'mr', 'ta', 'te', 'kn', 'ml', 'bn', 'bho'));
ALTER TABLE public.certificates DROP CONSTRAINT certificates_language_check,
  ADD CONSTRAINT certificates_language_check CHECK (language IN ('en', 'hi', 'mr', 'ta', 'te', 'kn', 'ml', 'bn', 'bho'));

-- The words an institute suggests to its recipients when they share. Used from Growth upwards, and ignored if the plan ends.
ALTER TABLE public.organizations ADD COLUMN share_caption text CHECK (char_length(btrim(share_caption)) BETWEEN 1 AND 300);

-- As before, plus the institute's words.
CREATE OR REPLACE FUNCTION public.get_recipient_certificate(_token uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'serial_number', c.serial_number, 'verification_token', c.verification_token,
    'recipient_name', c.recipient_name, 'recipient_data', c.recipient_data,
    'status', CASE WHEN c.status = 'active' AND c.valid_until <= now() THEN 'ended' ELSE c.status END,
    'issued_at', c.issued_at, 'valid_until', c.valid_until,
    'org_name', b.org_name, 'org_logo_url', b.org_logo_url,
    'show_qertiva', NOT public.has_growth_plan(c.organization_id), 'language', c.language,
    'share_caption', CASE WHEN public.has_growth_plan(c.organization_id) THEN o.share_caption END,
    'title', coalesce(nullif(btrim(d.render_config->>'templateName'), ''), t.name),
    'config', CASE WHEN c.status = 'active' THEN d.render_config END
  )
  FROM public.certificates AS c
  JOIN public.organizations AS o ON o.id = c.organization_id
  JOIN public.templates AS t ON t.id = c.template_id
  CROSS JOIN LATERAL public.get_org_branding_for_certificate(c.id) AS b
  LEFT JOIN public.certificate_batch_designs AS d ON d.batch_id = c.batch_id AND d.template_id = c.template_id
  WHERE c.recipient_token = _token AND c.status <> 'draft';
$$;
