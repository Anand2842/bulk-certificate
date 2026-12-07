CREATE FUNCTION public.activate_certificate_generation_row(_job_id uuid, _lease_token uuid, _certificate_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  batch record;
  certificate record;
  path text;
BEGIN
  IF _lease_token IS NULL THEN RETURN false; END IF;
  SELECT b.organization_id, b.status, b.lease_token, b.lease_until INTO batch
  FROM public.certificate_batches AS b WHERE b.id = _job_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  path := batch.organization_id::text || '/' || _job_id::text || '/'
    || _certificate_id::text || '/' || _lease_token::text || '.pdf';
  SELECT c.status, c.pdf_url INTO certificate FROM public.certificates AS c
  WHERE c.id = _certificate_id AND c.batch_id = _job_id AND c.organization_id = batch.organization_id
  FOR UPDATE;

  -- An earlier call may have committed even if its response was lost.
  IF certificate.pdf_url = 'storage:' || path THEN RETURN true; END IF;

  IF batch.status <> 'processing' OR batch.lease_token IS DISTINCT FROM _lease_token
    OR batch.lease_until IS NULL OR batch.lease_until <= clock_timestamp() THEN
    RETURN false;
  END IF;
  IF certificate.status IS NULL OR certificate.status NOT IN ('draft', 'active') OR certificate.pdf_url IS NOT NULL THEN
    RAISE EXCEPTION 'Certificate is no longer editable' USING ERRCODE = 'PT409';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'certificate-pdfs' AND name = path) THEN
    RAISE EXCEPTION 'Uploaded certificate PDF unavailable' USING ERRCODE = 'PT404';
  END IF;

  UPDATE public.certificates SET pdf_url = 'storage:' || path, status = 'active' WHERE id = _certificate_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.activate_certificate_generation_row(uuid, uuid, uuid)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.activate_certificate_generation_row(uuid, uuid, uuid) TO service_role;
