-- A recipient can tell the issuer that something on their certificate is wrong, from their
-- private link and without an account. The issuer sees it on the dashboard.
CREATE TABLE public.certificate_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  certificate_id uuid NOT NULL REFERENCES public.certificates(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
CREATE INDEX certificate_reports_open_idx ON public.certificate_reports(organization_id, created_at) WHERE resolved_at IS NULL;
CREATE INDEX certificate_reports_certificate_idx ON public.certificate_reports(certificate_id);
ALTER TABLE public.certificate_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.certificate_reports FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.report_wrong_details(_token uuid, _message text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  certificate public.certificates;
  note text := btrim(_message, E' \t\n\r');
BEGIN
  IF note IS NULL OR char_length(note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Describe what is wrong in 1 to 500 characters' USING ERRCODE = 'PT400';
  END IF;
  SELECT c.* INTO certificate FROM public.certificates AS c WHERE c.recipient_token = _token AND c.status <> 'draft' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Certificate unavailable' USING ERRCODE = 'PT404'; END IF;
  IF (SELECT count(*) FROM public.certificate_reports AS r WHERE r.certificate_id = certificate.id AND r.resolved_at IS NULL) >= 3 THEN
    RAISE EXCEPTION 'The issuer already has your messages about this certificate' USING ERRCODE = 'PT429';
  END IF;
  INSERT INTO public.certificate_reports (certificate_id, organization_id, message) VALUES (certificate.id, certificate.organization_id, note);
END;
$$;

CREATE FUNCTION public.list_certificate_reports(_organization_id uuid)
RETURNS TABLE(id uuid, message text, created_at timestamptz, certificate_id uuid, template_id uuid,
  recipient_name text, serial_number text, recipient_email text, recipient_phone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT r.id, r.message, r.created_at, c.id, c.template_id, c.recipient_name, c.serial_number, c.recipient_email, c.recipient_phone
  FROM public.certificate_reports AS r JOIN public.certificates AS c ON c.id = r.certificate_id
  WHERE r.organization_id = _organization_id AND r.resolved_at IS NULL AND public.is_org_admin(auth.uid(), _organization_id)
  ORDER BY r.created_at LIMIT 50;
$$;

CREATE FUNCTION public.resolve_certificate_report(_report_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.certificate_reports AS r SET resolved_at = now(), resolved_by = auth.uid()
  WHERE r.id = _report_id AND r.resolved_at IS NULL AND public.is_org_admin(auth.uid(), r.organization_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Message unavailable' USING ERRCODE = '42501'; END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.report_wrong_details(uuid, text), public.list_certificate_reports(uuid), public.resolve_certificate_report(uuid)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.report_wrong_details(uuid, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_certificate_reports(uuid), public.resolve_certificate_report(uuid) TO authenticated;
