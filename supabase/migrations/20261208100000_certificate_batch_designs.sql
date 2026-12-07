ALTER TABLE public.templates
  ADD CONSTRAINT templates_certificate_page_dimensions_check
    CHECK (width_px BETWEEN 1 AND 14400 AND height_px BETWEEN 1 AND 14400) NOT VALID;

ALTER TABLE public.certificate_batches
  ADD COLUMN generation_request_id uuid UNIQUE;

CREATE TABLE public.certificate_batch_designs (
  batch_id uuid NOT NULL REFERENCES public.certificate_batches(id) ON DELETE CASCADE,
  template_id uuid NOT NULL REFERENCES public.templates(id),
  render_config jsonb NOT NULL,
  verification_fields text[] NOT NULL DEFAULT '{}'::text[],
  PRIMARY KEY (batch_id, template_id)
);

ALTER TABLE public.certificate_batch_designs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.certificate_batch_designs FROM PUBLIC, anon, authenticated;
CREATE INDEX certificate_batch_designs_template_idx ON public.certificate_batch_designs(template_id);

CREATE FUNCTION public.valid_certificate_render_config(_config jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN jsonb_typeof(_config) = 'object'
    AND jsonb_typeof(_config->'fields') = 'array'
    AND jsonb_typeof(_config->'width') = 'number' AND jsonb_typeof(_config->'height') = 'number'
    AND _config->>'width' ~ '^[1-9][0-9]{0,4}$' AND _config->>'height' ~ '^[1-9][0-9]{0,4}$'
  THEN (_config->>'width')::integer <= 14400 AND (_config->>'height')::integer <= 14400
  ELSE false END;
$$;

CREATE FUNCTION public.validate_certificate_batch_config()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.render_config IS NULL OR (
    NEW.generation_request_id IS NOT NULL AND NEW.render_config = '{"version": 2}'::jsonb
  ) OR public.valid_certificate_render_config(NEW.render_config) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Invalid certificate render configuration';
END;
$$;

CREATE TRIGGER validate_certificate_batch_config
BEFORE INSERT OR UPDATE OF render_config, generation_request_id ON public.certificate_batches
FOR EACH ROW EXECUTE FUNCTION public.validate_certificate_batch_config();

CREATE FUNCTION public.queue_certificate_generation_v2(
  _organization_id uuid,
  _name text,
  _rows jsonb,
  _designs jsonb,
  _request_id uuid
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  existing public.certificate_batches;
  work_id uuid;
  default_design record;
  design_count integer;
  batch_name text := left(coalesce(nullif(btrim(_name), ''), 'Certificate batch'), 120);
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN
    RAISE EXCEPTION 'Organization unavailable' USING ERRCODE = '42501';
  END IF;
  IF _request_id IS NULL THEN RAISE EXCEPTION 'Generation request ID required'; END IF;
  IF jsonb_typeof(_rows) IS DISTINCT FROM 'array' OR jsonb_typeof(_designs) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Provide recipients and their designs';
  END IF;
  design_count := jsonb_array_length(_designs);
  IF jsonb_array_length(_rows) NOT BETWEEN 1 AND 10000 OR design_count NOT BETWEEN 1 AND jsonb_array_length(_rows) THEN
    RAISE EXCEPTION 'Provide 1 to 10,000 recipients and a design for each recipient';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(_request_id::text, 0));
  SELECT b.* INTO existing FROM public.certificate_batches AS b WHERE b.generation_request_id = _request_id;
  IF FOUND THEN
    IF existing.organization_id = _organization_id AND existing.created_by = auth.uid()
      AND existing.name = batch_name AND existing.recipient_rows = _rows
      AND (SELECT count(*) FROM public.certificate_batch_designs AS s WHERE s.batch_id = existing.id) = design_count
      AND NOT EXISTS (
        SELECT 1 FROM jsonb_to_recordset(_designs) AS d(template_id uuid, config jsonb, verification_fields text[])
        WHERE NOT EXISTS (
          SELECT 1 FROM public.certificate_batch_designs AS s WHERE s.batch_id = existing.id
          AND s.template_id = d.template_id AND s.render_config = d.config AND s.verification_fields = d.verification_fields
        )
      )
    THEN RETURN existing.id; END IF;
    RAISE EXCEPTION 'Generation request ID already used' USING ERRCODE = 'PT409';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(_designs) AS d(template_id uuid)
    LEFT JOIN public.templates AS t ON t.id = d.template_id AND t.organization_id = _organization_id
    WHERE t.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Template unavailable' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(_designs) AS d(template_id uuid, config jsonb, verification_fields text[])
    WHERE NOT public.valid_certificate_render_config(d.config)
      OR d.verification_fields IS NULL OR array_position(d.verification_fields, NULL) IS NOT NULL
  ) OR (
    SELECT count(DISTINCT d.template_id) FROM jsonb_to_recordset(_designs) AS d(template_id uuid)
  ) <> design_count THEN
    RAISE EXCEPTION 'Provide one valid snapshot per design';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(_rows) AS r(template_id uuid, recipient_data jsonb)
    WHERE r.template_id IS NULL OR jsonb_typeof(r.recipient_data) IS DISTINCT FROM 'object'
  ) OR EXISTS (
    SELECT 1
    FROM (SELECT DISTINCT r.template_id FROM jsonb_to_recordset(_rows) AS r(template_id uuid)) AS used
    FULL JOIN jsonb_to_recordset(_designs) AS d(template_id uuid) USING (template_id)
    WHERE used.template_id IS NULL OR d.template_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Assign every recipient to a configured design';
  END IF;

  SELECT d.* INTO STRICT default_design
  FROM jsonb_to_recordset(_designs) AS d(template_id uuid, config jsonb, verification_fields text[])
  WHERE d.template_id = (_rows->0->>'template_id')::uuid;

  -- Reuse the existing recipient, credit and permission checks in this transaction.
  work_id := public.queue_certificate_generation(
    _organization_id, default_design.template_id, batch_name, _rows, default_design.config, default_design.verification_fields
  );
  UPDATE public.certificate_batches SET generation_request_id = _request_id,
    render_config = '{"version": 2}'::jsonb, verification_fields = '{}'::text[]
  WHERE id = work_id;
  INSERT INTO public.certificate_batch_designs (batch_id, template_id, render_config, verification_fields)
  SELECT work_id, d.template_id, d.config, d.verification_fields
  FROM jsonb_to_recordset(_designs) AS d(template_id uuid, config jsonb, verification_fields text[]);
  RETURN work_id;
END;
$$;

CREATE FUNCTION public.claim_certificate_generation_internal(_allow_v2 boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  work public.certificate_batches;
  ready_designs jsonb;
BEGIN
  UPDATE public.certificate_batches AS b
  SET status = 'failed',
    generated_count = least(b.total_count, (
      SELECT count(*) FROM public.certificates AS c WHERE c.batch_id = b.id AND c.pdf_url IS NOT NULL
    )),
    failed_count = b.total_count - least(b.total_count, (
      SELECT count(*) FROM public.certificates AS c WHERE c.batch_id = b.id AND c.pdf_url IS NOT NULL
    )),
    last_error = 'interrupted', lease_token = NULL, lease_until = NULL, finished_at = now()
  WHERE b.status = 'processing' AND b.lease_until <= now() AND b.attempts >= 3
    AND (_allow_v2 OR b.generation_request_id IS NULL);

  WITH next_job AS (
    SELECT id FROM public.certificate_batches
    WHERE render_config IS NOT NULL AND attempts < 3
      AND (_allow_v2 OR generation_request_id IS NULL)
      AND (
        (status = 'pending' AND available_at <= now())
        OR (status = 'processing' AND lease_until <= now())
      )
    ORDER BY available_at, created_at, id
    LIMIT 1 FOR UPDATE SKIP LOCKED
  )
  UPDATE public.certificate_batches AS b
  SET status = 'processing', attempts = b.attempts + 1,
    lease_token = gen_random_uuid(), lease_until = now() + interval '2 minutes'
  FROM next_job WHERE b.id = next_job.id RETURNING b.* INTO work;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF work.generation_request_id IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'template_id', d.template_id, 'config', d.render_config, 'verification_fields', d.verification_fields
    ) ORDER BY d.template_id), '[]'::jsonb)
    INTO ready_designs FROM public.certificate_batch_designs AS d WHERE d.batch_id = work.id;
  END IF;

  RETURN jsonb_build_object(
    'id', work.id, 'lease_token', work.lease_token, 'organization_id', work.organization_id,
    'template_id', work.template_id, 'name', work.name, 'rows', work.recipient_rows, 'config', work.render_config,
    'verification_fields', work.verification_fields, 'designs', ready_designs
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_certificate_generation()
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.claim_certificate_generation_internal(false);
$$;

CREATE FUNCTION public.claim_certificate_generation_v2()
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.claim_certificate_generation_internal(true);
$$;

REVOKE ALL ON FUNCTION public.claim_certificate_generation_internal(boolean),
  public.claim_certificate_generation_v2(),
  public.queue_certificate_generation_v2(uuid, text, jsonb, jsonb, uuid)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_certificate_generation_v2() TO service_role;
GRANT EXECUTE ON FUNCTION public.queue_certificate_generation_v2(uuid, text, jsonb, jsonb, uuid) TO authenticated;
