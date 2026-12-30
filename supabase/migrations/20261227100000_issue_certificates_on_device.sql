-- Certificates are issued in one transaction: credits, codes and records are saved
-- together, or not at all. The issuer's own device then draws the PDFs from those
-- records, so new certificates have no stored PDF and pdf_url stays NULL.

CREATE FUNCTION public.new_certificate_code()
RETURNS text LANGUAGE sql VOLATILE SET search_path = '' AS $$
  SELECT 'QRT-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY') || '-'
    || upper(left(replace(gen_random_uuid()::text, '-', ''), 16));
$$;

-- charge_certificate_credit() debits one credit per row inserted here.
CREATE FUNCTION public.issue_queued_certificates(_batch_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.certificates (
    organization_id, template_id, batch_id, serial_number, recipient_name, recipient_email,
    recipient_data, verification_fields, status, issued_at, created_at
  )
  SELECT b.organization_id, d.template_id, b.id, r.item->>'serial_number', r.item->>'recipient_name',
    nullif(r.item->>'recipient_email', ''), r.item->'recipient_data', d.verification_fields, 'active',
    coalesce((d.render_config->>'issueDate')::timestamptz, now()),
    now() + r.pos * interval '1 microsecond' -- keeps the spreadsheet order
  FROM public.certificate_batches AS b
  CROSS JOIN LATERAL jsonb_array_elements(b.recipient_rows) WITH ORDINALITY AS r(item, pos)
  JOIN public.certificate_batch_designs AS d
    ON d.batch_id = b.id AND d.template_id = (r.item->>'template_id')::uuid
  WHERE b.id = _batch_id AND b.status = 'pending'
  ORDER BY r.pos;

  -- The certificates now hold the recipient details, so drop the queued copy.
  UPDATE public.certificate_batches
  SET status = 'completed', generated_count = total_count, recipient_rows = '[]'::jsonb, finished_at = now()
  WHERE id = _batch_id AND status = 'pending';
END;
$$;

CREATE FUNCTION public.issue_certificates(
  _organization_id uuid,
  _name text,
  _rows jsonb,
  _designs jsonb,
  _request_id uuid
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  work_id uuid;
  coded_rows jsonb;
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN
    RAISE EXCEPTION 'Organization unavailable' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(_rows) NOT BETWEEN 1 AND 10000 THEN
    RAISE EXCEPTION 'Provide 1 to 10,000 recipients';
  END IF;

  -- A retry after a lost response returns the batch that was already issued.
  PERFORM pg_advisory_xact_lock(hashtextextended(_request_id::text, 0));
  SELECT b.id INTO work_id FROM public.certificate_batches AS b
  WHERE b.generation_request_id = _request_id AND b.organization_id = _organization_id AND b.created_by = auth.uid();
  IF FOUND THEN RETURN work_id; END IF;

  SELECT jsonb_agg(r.item || jsonb_build_object('serial_number', public.new_certificate_code()) ORDER BY r.pos)
  INTO coded_rows FROM jsonb_array_elements(_rows) WITH ORDINALITY AS r(item, pos);
  work_id := public.queue_certificate_generation_v2(_organization_id, _name, coded_rows, _designs, _request_id);
  PERFORM public.issue_queued_certificates(work_id);
  RETURN work_id;
END;
$$;

-- Reissues are now completed when the replacement is inserted.
CREATE TRIGGER complete_certificate_reissue_on_issue
AFTER INSERT ON public.certificates
FOR EACH ROW WHEN (NEW.status = 'active' AND NEW.batch_id IS NOT NULL)
EXECUTE FUNCTION public.complete_certificate_reissue();

-- A reissue can also correct the recipient's name.
DROP FUNCTION public.manage_certificate_lifecycle(uuid, text, text, uuid, jsonb);
CREATE FUNCTION public.manage_certificate_lifecycle(
  _certificate_id uuid,
  _action text,
  _reason text,
  _request_id uuid,
  _legacy_config jsonb DEFAULT NULL,
  _recipient_name text DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  original public.certificates;
  previous public.certificate_lifecycle_events;
  actor uuid := auth.uid();
  note text := btrim(_reason, E' \t\n\r');
  event_action text;
  config jsonb;
  public_fields text[];
  work_id uuid;
  replacement_serial text;
  new_name text := nullif(btrim(_recipient_name), '');
  new_data jsonb;
BEGIN
  IF _request_id IS NULL OR note IS NULL OR char_length(note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Enter a reason of 1 to 500 characters' USING ERRCODE = 'PT400';
  END IF;
  event_action := CASE _action
    WHEN 'revoke' THEN 'revoked' WHEN 'expire' THEN 'expired' WHEN 'reissue' THEN 'reissue_requested'
  END;
  IF event_action IS NULL THEN RAISE EXCEPTION 'Unknown lifecycle action' USING ERRCODE = 'PT400'; END IF;

  SELECT c.* INTO original FROM public.certificates AS c
  WHERE c.id = _certificate_id AND c.status <> 'draft'
    AND public.is_org_admin(actor, c.organization_id)
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Certificate unavailable' USING ERRCODE = '42501'; END IF;

  SELECT e.* INTO previous FROM public.certificate_lifecycle_events AS e WHERE e.id = _request_id;
  IF FOUND THEN
    IF previous.certificate_id = original.id AND previous.actor_id = actor
      AND previous.action = event_action AND previous.reason = note THEN RETURN previous.id; END IF;
    RAISE EXCEPTION 'Lifecycle request ID already used' USING ERRCODE = 'PT409';
  END IF;

  IF _action = 'reissue' THEN
    IF original.status NOT IN ('active', 'revoked', 'expired') THEN
      RAISE EXCEPTION 'Use the replacement certificate for a new reissue' USING ERRCODE = 'PT409';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.certificate_lifecycle_events AS e
      JOIN public.certificate_batches AS b ON b.id = e.batch_id
      WHERE e.certificate_id = original.id AND e.action = 'reissue_requested'
        AND b.status IN ('pending', 'processing')
    ) THEN
      RAISE EXCEPTION 'A replacement is already being prepared' USING ERRCODE = 'PT409';
    END IF;

    SELECT p.render_config INTO config FROM public.certificate_batch_designs AS p
    WHERE p.batch_id = original.batch_id AND p.template_id = original.template_id;
    IF NOT FOUND THEN
      SELECT b.render_config INTO config FROM public.certificate_batches AS b
      WHERE b.id = original.batch_id AND b.template_id = original.template_id
        AND b.generation_request_id IS NULL AND public.valid_certificate_render_config(b.render_config);
    END IF;
    IF config IS NULL THEN
      IF _legacy_config IS NULL THEN
        RAISE EXCEPTION 'Load the saved template to reissue this older certificate' USING ERRCODE = 'PT422';
      END IF;
      IF NOT public.valid_certificate_render_config(_legacy_config) THEN
        RAISE EXCEPTION 'Saved template configuration is invalid' USING ERRCODE = 'PT400';
      END IF;
      config := _legacy_config;
    END IF;

    SELECT coalesce(original.verification_fields, t.verification_fields) INTO STRICT public_fields
    FROM public.templates AS t WHERE t.id = original.template_id;
    config := jsonb_set(config, '{issueDate}', to_jsonb(now()), true);
    replacement_serial := public.new_certificate_code();
    new_name := coalesce(new_name, original.recipient_name);
    -- Designs can repeat the name in other text, so correct those copies too.
    SELECT coalesce(jsonb_object_agg(d.key, CASE WHEN d.value = to_jsonb(original.recipient_name)
      THEN to_jsonb(new_name) ELSE d.value END), '{}'::jsonb)
    INTO new_data FROM jsonb_each(original.recipient_data) AS d;
    work_id := public.queue_certificate_generation_v2(
      original.organization_id, 'Reissue ' || original.serial_number,
      jsonb_build_array(jsonb_build_object(
        'template_id', original.template_id, 'serial_number', replacement_serial,
        'recipient_name', new_name, 'recipient_email', original.recipient_email,
        'recipient_data', new_data
      )),
      jsonb_build_array(jsonb_build_object(
        'template_id', original.template_id, 'config', config, 'verification_fields', public_fields
      )),
      _request_id
    );
  ELSE
    IF original.status <> 'active' THEN
      RAISE EXCEPTION 'Only active certificates can be revoked or expired' USING ERRCODE = 'PT409';
    END IF;
    UPDATE public.certificates SET status = event_action,
      revoked_at = CASE WHEN _action = 'revoke' THEN clock_timestamp() ELSE revoked_at END
    WHERE id = original.id;
  END IF;

  INSERT INTO public.certificate_lifecycle_events(
    id, organization_id, certificate_id, action, previous_status, reason, actor_id, batch_id, replacement_serial
  ) VALUES (
    _request_id, original.organization_id, original.id, event_action, original.status, note, actor, work_id, replacement_serial
  );
  IF work_id IS NOT NULL THEN PERFORM public.issue_queued_certificates(work_id); END IF;
  RETURN _request_id;
END;
$$;

-- Members need the saved design to draw a certificate again on any device.
GRANT SELECT ON public.certificate_batch_designs TO authenticated;
CREATE POLICY "Members can view batch designs"
ON public.certificate_batch_designs FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.certificate_batches AS b
  WHERE b.id = batch_id AND public.is_org_member(auth.uid(), b.organization_id)
));

REVOKE ALL ON FUNCTION public.new_certificate_code(), public.issue_queued_certificates(uuid),
  public.issue_certificates(uuid, text, jsonb, jsonb, uuid),
  public.manage_certificate_lifecycle(uuid, text, text, uuid, jsonb, text)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.issue_certificates(uuid, text, jsonb, jsonb, uuid),
  public.manage_certificate_lifecycle(uuid, text, text, uuid, jsonb, text) TO authenticated;

-- Without a worker, a batch queued the old way would wait forever.
REVOKE EXECUTE ON FUNCTION
  public.queue_certificate_generation(uuid, uuid, text, jsonb, jsonb, text[]),
  public.queue_certificate_generation_v2(uuid, text, jsonb, jsonb, uuid)
FROM authenticated;

-- Issued certificates now depend on their artwork. These three rules let any signed-in
-- user change another workspace's files. The "Org admins can ..." rules already cover admins.
DROP POLICY IF EXISTS "Admins can upload template files" ON storage.objects;
DROP POLICY IF EXISTS "Admins can update template files" ON storage.objects;
DROP POLICY IF EXISTS "Admins can delete template files" ON storage.objects;
