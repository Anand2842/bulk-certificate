CREATE TABLE public.certificate_lifecycle_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  certificate_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('revoked', 'expired', 'reissue_requested', 'reissued')),
  previous_status text NOT NULL CHECK (previous_status IN ('active', 'revoked', 'expired')),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  batch_id uuid,
  replacement_serial text,
  replacement_certificate_id uuid,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT lifecycle_reissue_event_details CHECK (
    (action IN ('reissue_requested', 'reissued')) = (batch_id IS NOT NULL)
    AND (action = 'reissue_requested') = (replacement_serial IS NOT NULL)
    AND (action = 'reissued') = (replacement_certificate_id IS NOT NULL)
  ),
  CONSTRAINT lifecycle_certificate_fkey FOREIGN KEY (certificate_id)
    REFERENCES public.certificates(id) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT lifecycle_replacement_fkey FOREIGN KEY (replacement_certificate_id)
    REFERENCES public.certificates(id) DEFERRABLE INITIALLY DEFERRED
);

ALTER TABLE public.certificate_lifecycle_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.certificate_lifecycle_events FROM PUBLIC, anon, authenticated;
CREATE INDEX certificate_lifecycle_history_idx ON public.certificate_lifecycle_events(certificate_id, occurred_at DESC, id);
CREATE UNIQUE INDEX certificate_lifecycle_reissue_batch_idx ON public.certificate_lifecycle_events(batch_id)
  WHERE action = 'reissue_requested';
CREATE UNIQUE INDEX certificate_lifecycle_reissue_source_idx ON public.certificate_lifecycle_events(certificate_id)
  WHERE action = 'reissued';
CREATE UNIQUE INDEX certificate_lifecycle_reissue_replacement_idx ON public.certificate_lifecycle_events(replacement_certificate_id)
  WHERE replacement_certificate_id IS NOT NULL;

CREATE FUNCTION public.guard_certificate_lifecycle_status()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.status NOT IN ('draft', 'active') OR NEW.revoked_at IS NOT NULL THEN
        RAISE EXCEPTION 'Create active certificates or drafts and use lifecycle actions for changes' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.status IS DISTINCT FROM OLD.status OR NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
      RAISE EXCEPTION 'Use a certificate lifecycle action to change status' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_certificate_lifecycle_status
BEFORE INSERT OR UPDATE OF status, revoked_at ON public.certificates
FOR EACH ROW EXECUTE FUNCTION public.guard_certificate_lifecycle_status();

CREATE FUNCTION public.get_certificate_lifecycle(_certificate_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'status', c.status,
    'events', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', e.id, 'action', e.action, 'reason', e.reason, 'actor_id', e.actor_id,
        'previous_status', e.previous_status, 'occurred_at', e.occurred_at,
        'batch_status', CASE WHEN e.batch_id IS NOT NULL THEN coalesce(b.status, 'removed') END,
        'replacement_serial', r.serial_number, 'replacement_token', r.verification_token,
        'original_serial', original.serial_number
      ) ORDER BY e.occurred_at DESC, e.id)
      FROM public.certificate_lifecycle_events AS e
      LEFT JOIN public.certificate_batches AS b ON b.id = e.batch_id
      LEFT JOIN public.certificates AS r ON r.id = e.replacement_certificate_id
      LEFT JOIN public.certificates AS original ON original.id = e.certificate_id
      WHERE (e.certificate_id = c.id OR e.replacement_certificate_id = c.id)
        AND e.organization_id = c.organization_id
    ), '[]'::jsonb)
  )
  FROM public.certificates AS c
  WHERE c.id = _certificate_id AND c.status <> 'draft'
    AND public.is_org_admin(auth.uid(), c.organization_id);
$$;

CREATE FUNCTION public.manage_certificate_lifecycle(
  _certificate_id uuid,
  _action text,
  _reason text,
  _request_id uuid,
  _legacy_config jsonb DEFAULT NULL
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
    replacement_serial := 'CERT-' || upper(replace(gen_random_uuid()::text, '-', ''));
    work_id := public.queue_certificate_generation_v2(
      original.organization_id, 'Reissue ' || original.serial_number,
      jsonb_build_array(jsonb_build_object(
        'template_id', original.template_id, 'serial_number', replacement_serial,
        'recipient_name', original.recipient_name, 'recipient_email', original.recipient_email,
        'recipient_data', original.recipient_data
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
  RETURN _request_id;
END;
$$;

CREATE FUNCTION public.complete_certificate_reissue()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  request public.certificate_lifecycle_events;
  original public.certificates;
BEGIN
  SELECT e.* INTO request FROM public.certificate_lifecycle_events AS e
  WHERE e.batch_id = NEW.batch_id AND e.action = 'reissue_requested';
  IF NOT FOUND THEN RETURN NEW; END IF;
  SELECT c.* INTO original FROM public.certificates AS c WHERE c.id = request.certificate_id FOR UPDATE;
  IF NOT FOUND OR original.organization_id <> NEW.organization_id OR original.template_id <> NEW.template_id
    OR request.replacement_serial <> NEW.serial_number
    OR original.status NOT IN ('active', 'revoked', 'expired') THEN
    RAISE EXCEPTION 'The original certificate can no longer be reissued' USING ERRCODE = 'PT409';
  END IF;
  UPDATE public.certificates SET status = 'reissued' WHERE id = original.id;
  INSERT INTO public.certificate_lifecycle_events(
    organization_id, certificate_id, action, previous_status, reason, actor_id, batch_id, replacement_certificate_id
  ) VALUES (
    original.organization_id, original.id, 'reissued', original.status, request.reason, request.actor_id, request.batch_id, NEW.id
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER complete_certificate_reissue
AFTER UPDATE OF status ON public.certificates
FOR EACH ROW WHEN (OLD.status = 'draft' AND NEW.status = 'active' AND NEW.pdf_url IS NOT NULL)
EXECUTE FUNCTION public.complete_certificate_reissue();

REVOKE ALL ON FUNCTION public.get_certificate_lifecycle(uuid),
  public.manage_certificate_lifecycle(uuid, text, text, uuid, jsonb),
  public.complete_certificate_reissue(), public.guard_certificate_lifecycle_status()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_certificate_lifecycle(uuid),
  public.manage_certificate_lifecycle(uuid, text, text, uuid, jsonb)
TO authenticated;
