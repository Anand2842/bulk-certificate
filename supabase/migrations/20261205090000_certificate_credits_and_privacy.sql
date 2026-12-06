CREATE TABLE public.certificate_credit_accounts (
  account_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  balance integer NOT NULL DEFAULT 50 CHECK (balance >= 0)
);

ALTER TABLE public.certificate_credit_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.certificate_credit_accounts FROM anon, authenticated;

CREATE FUNCTION public.certificate_credit_balance(_organization_id uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_org_member(auth.uid(), _organization_id) THEN
    RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501';
  END IF;

  RETURN (
    SELECT coalesce(a.balance, 50)
    FROM public.organizations AS o
    LEFT JOIN public.certificate_credit_accounts AS a ON a.account_id = o.owner_id
    WHERE o.id = _organization_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.certificate_credit_balance(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.certificate_credit_balance(uuid) TO authenticated;

ALTER TABLE public.certificates
  DROP CONSTRAINT certificates_status_check,
  ADD CONSTRAINT certificates_status_check CHECK (status IN ('draft', 'active', 'revoked', 'reissued', 'expired')),
  ADD COLUMN verification_fields text[];

CREATE FUNCTION public.charge_certificate_credit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  credit_account uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.organization_id <> OLD.organization_id
      OR NEW.verification_token <> OLD.verification_token
      OR NEW.serial_number <> OLD.serial_number THEN
      RAISE EXCEPTION 'Certificate identity cannot change';
    END IF;
    IF OLD.status <> 'draft' THEN
      IF NEW.status = 'draft' THEN
        RAISE EXCEPTION 'An issued certificate cannot become a draft';
      END IF;
      RETURN NEW;
    END IF;
  END IF;

  IF NEW.status = 'draft' THEN
    RETURN NEW;
  END IF;

  SELECT owner_id INTO STRICT credit_account
  FROM public.organizations WHERE id = NEW.organization_id;

  INSERT INTO public.certificate_credit_accounts (account_id)
  VALUES (credit_account) ON CONFLICT DO NOTHING;

  UPDATE public.certificate_credit_accounts SET balance = balance - 1
  WHERE account_id = credit_account AND balance > 0;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not enough certificate credits' USING ERRCODE = 'PT402';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.charge_certificate_credit() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER charge_certificate_credit
BEFORE INSERT OR UPDATE OF status, organization_id, serial_number, verification_token ON public.certificates
FOR EACH ROW EXECUTE FUNCTION public.charge_certificate_credit();

CREATE POLICY "Admins can discard certificate drafts"
ON public.certificates FOR DELETE TO authenticated
USING (status = 'draft' AND public.is_org_admin(auth.uid(), organization_id));

-- New hosted projects require table grants in addition to row policies.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.organizations, public.templates, public.template_fields,
  public.certificate_batches, public.certificates TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.organization_members TO authenticated;
GRANT SELECT ON public.certificate_verifications TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_user_organization(text, text, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.verify_certificate_by_token(_token text)
RETURNS TABLE (
  id uuid,
  serial_number text,
  recipient_name text,
  recipient_data jsonb,
  status text,
  issued_at timestamptz,
  organization_id uuid
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT c.id, c.serial_number, c.recipient_name,
    coalesce((
      SELECT jsonb_object_agg(field.key, field.value)
      FROM jsonb_each(c.recipient_data) AS field
      WHERE field.key = ANY(coalesce(c.verification_fields, t.verification_fields))
        AND field.key <> 'recipient_email'
    ), '{}'::jsonb),
    c.status, c.issued_at, c.organization_id
  FROM public.certificates AS c
  JOIN public.templates AS t ON t.id = c.template_id
  WHERE c.status <> 'draft'
    AND (c.verification_token = _token OR c.serial_number = _token)
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.get_org_branding_for_certificate(_cert_id uuid)
RETURNS TABLE(org_name text, org_logo_url text, verification_fields text[])
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT o.name, o.logo_url, coalesce(c.verification_fields, t.verification_fields)
  FROM public.certificates AS c
  JOIN public.organizations AS o ON o.id = c.organization_id
  JOIN public.templates AS t ON t.id = c.template_id
  WHERE c.id = _cert_id AND c.status <> 'draft';
$$;

GRANT EXECUTE ON FUNCTION public.verify_certificate_by_token(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_org_branding_for_certificate(uuid) TO anon, authenticated;

DROP POLICY IF EXISTS "Anyone can log a verification" ON public.certificate_verifications;
DROP POLICY IF EXISTS "Authenticated can log a verification" ON public.certificate_verifications;

CREATE FUNCTION public.log_certificate_verification(_token text, _user_agent text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.certificate_verifications (certificate_id, user_agent)
  SELECT c.id, left(_user_agent, 512) FROM public.certificates AS c
  WHERE c.status = 'active' AND (c.verification_token = _token OR c.serial_number = _token)
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.log_certificate_verification(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.log_certificate_verification(text, text) TO anon, authenticated;

INSERT INTO storage.buckets (id, name, public)
VALUES ('certificate-pdfs', 'certificate-pdfs', false);

CREATE POLICY "Workspace members can download certificate PDFs"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'certificate-pdfs'
  AND public.is_org_member(auth.uid(), ((storage.foldername(name))[1])::uuid)
);

CREATE POLICY "Workspace admins can upload certificate PDFs"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'certificate-pdfs'
  AND public.is_org_admin(auth.uid(), ((storage.foldername(name))[1])::uuid)
);

CREATE POLICY "Workspace admins can delete certificate PDFs"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'certificate-pdfs'
  AND public.is_org_admin(auth.uid(), ((storage.foldername(name))[1])::uuid)
);
