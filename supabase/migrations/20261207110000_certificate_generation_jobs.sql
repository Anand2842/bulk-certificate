-- Certificate issuance can outlive the browser tab. A service-role worker
-- claims a queued batch, renders each draft, uploads the PDF, and activates it.
-- The existing active-status trigger remains the only credit debit.
ALTER TABLE public.certificate_batches
  ADD COLUMN recipient_rows jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN render_config jsonb,
  ADD COLUMN verification_fields text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  ADD COLUMN failed_count integer NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  ADD COLUMN available_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN lease_token uuid,
  ADD COLUMN lease_until timestamptz,
  ADD COLUMN last_error text CHECK (last_error IN ('render', 'storage', 'credits', 'interrupted', 'validation')),
  ADD COLUMN finished_at timestamptz;

CREATE INDEX certificate_batches_queue_idx
  ON public.certificate_batches (available_at, created_at)
  WHERE render_config IS NOT NULL AND status IN ('pending', 'processing');

CREATE FUNCTION public.queue_certificate_generation(
  _organization_id uuid,
  _template_id uuid,
  _name text,
  _rows jsonb,
  _config jsonb,
  _verification_fields text[]
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  account uuid;
  balance integer;
  row_count integer;
  work_id uuid;
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN
    RAISE EXCEPTION 'Organization unavailable' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.templates
    WHERE id = _template_id AND organization_id = _organization_id
  ) THEN
    RAISE EXCEPTION 'Template unavailable' USING ERRCODE = '42501';
  END IF;
  IF _config IS NULL OR jsonb_typeof(_config) <> 'object'
    OR jsonb_typeof(_config->'fields') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Render configuration required';
  END IF;
  IF _rows IS NULL OR jsonb_typeof(_rows) <> 'array' THEN
    RAISE EXCEPTION 'Provide 1 to 10,000 recipients';
  END IF;
  row_count := jsonb_array_length(_rows);
  IF row_count NOT BETWEEN 1 AND 10000 THEN
    RAISE EXCEPTION 'Provide 1 to 10,000 recipients';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(_rows) AS r(recipient_name text, serial_number text)
    WHERE r.recipient_name IS NULL OR char_length(btrim(r.recipient_name)) NOT BETWEEN 1 AND 180
      OR r.serial_number IS NULL OR char_length(btrim(r.serial_number)) NOT BETWEEN 1 AND 120
      OR r.recipient_name ~ '[[:cntrl:]]' OR r.serial_number ~ '[[:cntrl:]]'
  ) OR (
    SELECT count(DISTINCT btrim(r.serial_number))
    FROM jsonb_to_recordset(_rows) AS r(serial_number text)
  ) <> row_count OR EXISTS (
    SELECT 1 FROM jsonb_to_recordset(_rows) AS r(serial_number text)
    JOIN public.certificates AS c ON c.serial_number = btrim(r.serial_number)
  ) THEN
    RAISE EXCEPTION 'Provide one nonblank name and unique serial number per row';
  END IF;

  SELECT owner_id INTO STRICT account FROM public.organizations WHERE id = _organization_id;
  INSERT INTO public.certificate_credit_accounts (account_id) VALUES (account) ON CONFLICT DO NOTHING;
  SELECT a.balance INTO balance FROM public.certificate_credit_accounts AS a WHERE a.account_id = account;
  IF balance IS NULL THEN balance := 0; END IF;
  IF balance < row_count THEN
    RAISE EXCEPTION 'Not enough certificate credits' USING ERRCODE = 'PT402';
  END IF;

  INSERT INTO public.certificate_batches (
    organization_id, template_id, name, total_count, status, created_by,
    recipient_rows, render_config, verification_fields
  ) VALUES (
    _organization_id, _template_id,
    left(coalesce(nullif(btrim(_name), ''), 'Certificate batch'), 120),
    row_count, 'pending', auth.uid(),
    _rows, _config, coalesce(_verification_fields, '{}'::text[])
  ) RETURNING id INTO work_id;

  RETURN work_id;
END;
$$;

CREATE FUNCTION public.get_certificate_generation(_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'id', b.id, 'status', b.status, 'generated_count', b.generated_count,
    'failed_count', b.failed_count, 'total_count', b.total_count,
    'attempts', b.attempts, 'last_error', b.last_error
  )
  FROM public.certificate_batches AS b
  WHERE b.id = _id AND public.is_org_member(auth.uid(), b.organization_id);
$$;

CREATE FUNCTION public.claim_certificate_generation()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE work public.certificate_batches;
BEGIN
  -- A dead worker can be replaced. Stop after three interrupted leases so a
  -- broken render cannot retry forever.
  UPDATE public.certificate_batches AS b
  SET status = 'failed',
    generated_count = least(b.total_count, (
      SELECT count(*) FROM public.certificates AS c
      WHERE c.batch_id = b.id AND c.pdf_url IS NOT NULL
    )),
    failed_count = b.total_count - least(b.total_count, (
      SELECT count(*) FROM public.certificates AS c
      WHERE c.batch_id = b.id AND c.pdf_url IS NOT NULL
    )),
    last_error = 'interrupted', lease_token = NULL, lease_until = NULL, finished_at = now()
  WHERE b.status = 'processing' AND b.lease_until <= now() AND b.attempts >= 3;

  WITH next_job AS (
    SELECT id FROM public.certificate_batches
    WHERE render_config IS NOT NULL AND attempts < 3 AND (
      (status = 'pending' AND available_at <= now())
      OR (status = 'processing' AND lease_until <= now())
    )
    ORDER BY available_at, created_at, id
    LIMIT 1 FOR UPDATE SKIP LOCKED
  )
  UPDATE public.certificate_batches AS b
  SET status = 'processing', attempts = b.attempts + 1,
    lease_token = gen_random_uuid(), lease_until = now() + interval '2 minutes'
  FROM next_job WHERE b.id = next_job.id
  RETURNING b.* INTO work;
  IF NOT FOUND THEN RETURN NULL; END IF;

  RETURN jsonb_build_object(
    'id', work.id,
    'lease_token', work.lease_token,
    'organization_id', work.organization_id,
    'template_id', work.template_id,
    'name', work.name,
    'rows', work.recipient_rows,
    'config', work.render_config,
    'verification_fields', work.verification_fields
  );
END;
$$;

CREATE FUNCTION public.update_certificate_generation(
  _job_id uuid,
  _lease_token uuid,
  _generated integer,
  _failed integer
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.certificate_batches
  SET generated_count = greatest(generated_count, least(total_count, greatest(0, _generated))),
    failed_count = greatest(failed_count, least(total_count, greatest(0, _failed))),
    lease_until = now() + interval '2 minutes'
  WHERE id = _job_id AND lease_token = _lease_token AND lease_until > now()
    AND status = 'processing';
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.fail_certificate_generation(
  _job_id uuid,
  _lease_token uuid,
  _reason text,
  _retry boolean,
  _generated integer,
  _failed integer
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF _reason NOT IN ('render', 'storage', 'credits', 'interrupted', 'validation') THEN
    RAISE EXCEPTION 'Unknown generation failure';
  END IF;
  UPDATE public.certificate_batches
  SET status = CASE WHEN _retry AND attempts < 3 THEN 'pending' ELSE 'failed' END,
    generated_count = greatest(generated_count, least(total_count, greatest(0, _generated))),
    failed_count = CASE WHEN _retry AND attempts < 3
      THEN greatest(failed_count, least(total_count, greatest(0, _failed)))
      ELSE total_count - least(total_count, greatest(generated_count, 0, _generated)) END,
    available_at = now() + make_interval(secs => attempts * 15),
    last_error = _reason, lease_token = NULL, lease_until = NULL,
    finished_at = CASE WHEN _retry AND attempts < 3 THEN NULL ELSE now() END
  WHERE id = _job_id AND lease_token = _lease_token AND lease_until > now()
    AND status = 'processing';
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.finish_certificate_generation(
  _job_id uuid,
  _lease_token uuid,
  _generated integer,
  _failed integer,
  _reason text
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF _reason IS NOT NULL AND _reason NOT IN ('render', 'storage', 'credits', 'interrupted', 'validation') THEN
    RAISE EXCEPTION 'Unknown generation failure';
  END IF;
  UPDATE public.certificate_batches
  SET status = CASE WHEN _generated > 0 THEN 'completed' ELSE 'failed' END,
    generated_count = least(total_count, greatest(0, _generated)),
    failed_count = total_count - least(total_count, greatest(0, _generated)),
    last_error = CASE WHEN _failed > 0 THEN _reason ELSE NULL END,
    lease_token = NULL, lease_until = NULL, finished_at = now()
  WHERE id = _job_id AND lease_token = _lease_token AND lease_until > now()
    AND status = 'processing';
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION
  public.queue_certificate_generation(uuid, uuid, text, jsonb, jsonb, text[]),
  public.get_certificate_generation(uuid),
  public.claim_certificate_generation(),
  public.update_certificate_generation(uuid, uuid, integer, integer),
  public.fail_certificate_generation(uuid, uuid, text, boolean, integer, integer),
  public.finish_certificate_generation(uuid, uuid, integer, integer, text)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
  public.queue_certificate_generation(uuid, uuid, text, jsonb, jsonb, text[]),
  public.get_certificate_generation(uuid)
TO authenticated;

GRANT EXECUTE ON FUNCTION
  public.claim_certificate_generation(),
  public.update_certificate_generation(uuid, uuid, integer, integer),
  public.fail_certificate_generation(uuid, uuid, text, boolean, integer, integer),
  public.finish_certificate_generation(uuid, uuid, integer, integer, text)
TO service_role;
