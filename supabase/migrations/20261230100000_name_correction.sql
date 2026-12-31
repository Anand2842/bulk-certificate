-- An issuer can correct a recipient's name on an issued certificate. The code, QR code and
-- private link stay the same, nothing is charged, and the old and new names are recorded.
ALTER TABLE public.certificate_lifecycle_events
  ADD COLUMN previous_name text,
  ADD COLUMN new_name text,
  DROP CONSTRAINT certificate_lifecycle_events_action_check,
  ADD CONSTRAINT certificate_lifecycle_events_action_check
    CHECK (action IN ('revoked', 'expired', 'reissue_requested', 'reissued', 'corrected')),
  ADD CONSTRAINT lifecycle_correction_details CHECK (
    (action = 'corrected') = (new_name IS NOT NULL) AND (action = 'corrected') = (previous_name IS NOT NULL));

-- Issued certificates change only through the functions that record who, when and why. Without
-- this, an admin could rename one through the API: no history, and one free certificate reused
-- for any number of people.
REVOKE INSERT, UPDATE ON public.certificates FROM anon, authenticated;

CREATE FUNCTION public.correct_certificate_name(_certificate_id uuid, _recipient_name text, _reason text, _request_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  original public.certificates;
  previous public.certificate_lifecycle_events;
  actor uuid := auth.uid();
  note text := btrim(_reason, E' \t\n\r');
  corrected text := btrim(_recipient_name, E' \t\n\r');
BEGIN
  IF _request_id IS NULL OR note IS NULL OR char_length(note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Enter a reason of 1 to 500 characters' USING ERRCODE = 'PT400';
  END IF;
  IF corrected IS NULL OR char_length(corrected) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'Enter a name of 1 to 200 characters' USING ERRCODE = 'PT400';
  END IF;

  SELECT c.* INTO original FROM public.certificates AS c
  WHERE c.id = _certificate_id AND c.status <> 'draft' AND public.is_org_admin(actor, c.organization_id)
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Certificate unavailable' USING ERRCODE = '42501'; END IF;

  SELECT e.* INTO previous FROM public.certificate_lifecycle_events AS e WHERE e.id = _request_id;
  IF FOUND THEN
    IF previous.certificate_id = original.id AND previous.actor_id = actor
      AND previous.action = 'corrected' AND previous.new_name = corrected THEN RETURN previous.id; END IF;
    RAISE EXCEPTION 'Lifecycle request ID already used' USING ERRCODE = 'PT409';
  END IF;

  IF original.status <> 'active' THEN
    RAISE EXCEPTION 'Only an active certificate can be corrected' USING ERRCODE = 'PT409';
  END IF;
  IF corrected = original.recipient_name THEN
    RAISE EXCEPTION 'The certificate already shows this name' USING ERRCODE = 'PT400';
  END IF;
  -- Enough for a genuine mistake, too few to pass one certificate from person to person.
  IF (SELECT count(*) FROM public.certificate_lifecycle_events AS e
      WHERE e.certificate_id = original.id AND e.action = 'corrected') >= 3 THEN
    RAISE EXCEPTION 'This certificate has been corrected 3 times. Reissue it instead.' USING ERRCODE = 'PT409';
  END IF;
  -- A stored PDF still shows the old name, so it must be possible to draw a new one.
  IF original.pdf_url IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.certificate_batch_designs AS d
    WHERE d.batch_id = original.batch_id AND d.template_id = original.template_id
  ) THEN
    RAISE EXCEPTION 'This older certificate has no saved design. Reissue it instead.' USING ERRCODE = 'PT409';
  END IF;

  UPDATE public.certificates SET recipient_name = corrected, pdf_url = NULL, updated_at = now(),
    -- Designs can repeat the name in other text, so correct those copies too.
    recipient_data = (SELECT coalesce(jsonb_object_agg(d.key, CASE WHEN d.value = to_jsonb(original.recipient_name)
      THEN to_jsonb(corrected) ELSE d.value END), '{}'::jsonb) FROM jsonb_each(original.recipient_data) AS d)
  WHERE id = original.id;
  INSERT INTO public.certificate_lifecycle_events (id, organization_id, certificate_id, action, previous_status, reason, actor_id, previous_name, new_name)
  VALUES (_request_id, original.organization_id, original.id, 'corrected', original.status, note, actor, original.recipient_name, corrected);
  RETURN _request_id;
END;
$$;
REVOKE ALL ON FUNCTION public.correct_certificate_name(uuid, text, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.correct_certificate_name(uuid, text, text, uuid) TO authenticated;

-- Same as 20261208110000, with the names added to the history.
CREATE OR REPLACE FUNCTION public.get_certificate_lifecycle(_certificate_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'status', c.status,
    'events', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', e.id, 'action', e.action, 'reason', e.reason, 'actor_id', e.actor_id,
        'previous_status', e.previous_status, 'occurred_at', e.occurred_at,
        'previous_name', e.previous_name, 'new_name', e.new_name,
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

-- Same as 20261228130000, plus 'correct'.
CREATE OR REPLACE FUNCTION public.support_manage_certificate(_certificate_id uuid, _action text, _reason text, _request_id uuid, _recipient_name text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := public.require_support();
  organization uuid;
BEGIN
  SELECT organization_id INTO STRICT organization FROM public.certificates WHERE id = _certificate_id;
  PERFORM set_config('qertiva.support_organization', organization::text, true);
  IF _action = 'correct' THEN
    PERFORM public.correct_certificate_name(_certificate_id, _recipient_name, _reason, _request_id);
  ELSE
    PERFORM public.manage_certificate_lifecycle(_certificate_id, _action, _reason, _request_id, NULL, _recipient_name);
  END IF;
  PERFORM set_config('qertiva.support_organization', '', true);
  INSERT INTO public.support_actions (id, actor_id, organization_id, action, detail, reason)
  VALUES (_request_id, actor, organization, 'certificate_' || _action, jsonb_build_object('certificate_id', _certificate_id), _reason)
  ON CONFLICT (id) DO NOTHING;
  RETURN _request_id;
END;
$$;

-- Same as 20261228120000, plus 'corrected', so the email can say why it is being sent again.
CREATE OR REPLACE FUNCTION public.claim_certificate_emails()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE work uuid;
BEGIN
  UPDATE public.certificate_emails SET status = 'failed', detail = 'Sending was interrupted', lease_until = NULL, updated_at = now()
  WHERE status = 'sending' AND lease_until < now() AND first_tried_at < now() - interval '20 hours';

  PERFORM pg_advisory_xact_lock(hashtextextended('claim_certificate_emails', 0));
  SELECT e.group_id INTO work FROM public.certificate_emails AS e
  WHERE e.status = 'sending' AND e.lease_until < now() ORDER BY e.first_tried_at LIMIT 1;
  IF work IS NOT NULL THEN
    UPDATE public.certificate_emails SET lease_until = now() + interval '3 minutes' WHERE group_id = work AND status = 'sending';
  ELSE
    work := gen_random_uuid();
    UPDATE public.certificate_emails AS e SET status = 'sending', group_id = work, first_tried_at = now(),
      lease_until = now() + interval '3 minutes', updated_at = now()
    WHERE e.id IN (SELECT q.id FROM public.certificate_emails AS q WHERE q.status = 'queued' ORDER BY q.created_at, q.id LIMIT 100);
    IF NOT FOUND THEN RETURN NULL; END IF;
  END IF;

  RETURN (SELECT jsonb_build_object('group_id', work, 'emails', jsonb_agg(jsonb_build_object(
      'id', e.id, 'email', e.email, 'reply_to', e.reply_to, 'recipient_name', c.recipient_name,
      'recipient_token', c.recipient_token, 'code', c.serial_number, 'valid_until', c.valid_until,
      -- Fixed when the email is queued: a retry must send the provider the same words.
      'corrected', EXISTS (SELECT 1 FROM public.certificate_lifecycle_events AS l
        WHERE l.certificate_id = c.id AND l.action = 'corrected' AND l.occurred_at < e.created_at),
      'org_name', b.org_name, 'org_logo_url', b.org_logo_url, 'color', o.brand_primary_color) ORDER BY e.id))
    FROM public.certificate_emails AS e
    JOIN public.certificates AS c ON c.id = e.certificate_id
    JOIN public.organizations AS o ON o.id = e.organization_id
    CROSS JOIN LATERAL public.get_org_branding_for_certificate(c.id) AS b
    WHERE e.group_id = work AND e.status = 'sending');
END;
$$;
