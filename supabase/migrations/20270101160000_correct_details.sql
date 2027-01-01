-- An issuer can correct the other details on a certificate too, such as the course or the date, in the same way as the name:
-- same code, QR code and link, no charge, at most 3 times, and the old and new values are recorded with who, when and why.
ALTER TABLE public.certificate_lifecycle_events ADD COLUMN corrected_details jsonb
  CHECK (corrected_details IS NULL OR (action = 'corrected' AND jsonb_typeof(corrected_details) = 'array'));

-- The history is never rewritten. Closing an account still clears the link to the person.
CREATE FUNCTION public.keep_history_as_written()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF to_jsonb(NEW) - 'actor_id' IS DISTINCT FROM to_jsonb(OLD) - 'actor_id'
    OR (NEW.actor_id IS DISTINCT FROM OLD.actor_id AND NEW.actor_id IS NOT NULL) THEN
    RAISE EXCEPTION 'The history of a certificate is never changed.' USING ERRCODE = 'PT409';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER keep_history_as_written BEFORE UPDATE ON public.certificate_lifecycle_events
FOR EACH ROW EXECUTE FUNCTION public.keep_history_as_written();

-- As before, and two letters typed in the wrong order count as one mistake, so "Ahsa" can become "Asha".
CREATE OR REPLACE FUNCTION public.letters_apart(_a text, _b text)
RETURNS integer LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  before_that integer[];
  above integer[] := ARRAY(SELECT generate_series(0, char_length(_b)));
  here integer[];
  least_cost integer;
BEGIN
  FOR i IN 1..char_length(_a) LOOP
    here := ARRAY[i];
    FOR j IN 1..char_length(_b) LOOP
      least_cost := least(above[j + 1] + 1, here[j] + 1, above[j] + CASE WHEN substr(_a, i, 1) = substr(_b, j, 1) THEN 0 ELSE 1 END);
      IF i > 1 AND j > 1 AND substr(_a, i, 1) = substr(_b, j - 1, 1) AND substr(_a, i - 1, 1) = substr(_b, j, 1) THEN
        least_cost := least(least_cost, before_that[j - 1] + 1);
      END IF;
      here := here || least_cost;
    END LOOP;
    before_that := above;
    above := here;
  END LOOP;
  RETURN above[char_length(_b) + 1];
END;
$$;

-- As before, and the new name is also compared with the one first issued. Three small steps could end at another person.
CREATE OR REPLACE FUNCTION public.guard_corrected_name()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE issued_to text;
BEGIN
  IF NEW.new_name = NEW.previous_name OR NOT public.feature_on('identity_check') THEN RETURN NEW; END IF;
  SELECT e.previous_name INTO issued_to FROM public.certificate_lifecycle_events AS e
  WHERE e.certificate_id = NEW.certificate_id AND e.action = 'corrected' ORDER BY e.occurred_at, e.id LIMIT 1;
  IF NOT public.same_person(NEW.previous_name, NEW.new_name) OR NOT public.same_person(coalesce(issued_to, NEW.previous_name), NEW.new_name) THEN
    RAISE EXCEPTION 'This looks like a different person. Revoke this certificate and issue a new one.' USING ERRCODE = 'PT409';
  END IF;
  RETURN NEW;
END;
$$;

-- _details holds only what should change, for example {"course": "Tally Prime"}.
CREATE FUNCTION public.correct_certificate(_certificate_id uuid, _recipient_name text, _details jsonb, _reason text, _request_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  original public.certificates;
  previous public.certificate_lifecycle_events;
  actor uuid := auth.uid();
  note text := btrim(_reason, E' \t\n\r');
  corrected text := btrim(_recipient_name, E' \t\n\r');
  first_name text;
  changes jsonb := '[]'::jsonb;
  detail record;
BEGIN
  IF _request_id IS NULL OR note IS NULL OR char_length(note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Enter a reason of 1 to 500 characters' USING ERRCODE = 'PT400';
  END IF;
  IF corrected IS NULL OR char_length(corrected) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'Enter a name of 1 to 200 characters' USING ERRCODE = 'PT400';
  END IF;
  IF jsonb_typeof(coalesce(_details, '{}'::jsonb)) <> 'object' THEN
    RAISE EXCEPTION 'Send the details as names and values' USING ERRCODE = 'PT400';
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

  first_name := (public.name_words(original.recipient_name))[1];
  FOR detail IN SELECT d.key, btrim(d.value #>> '{}', E' \t\n\r') AS value, jsonb_typeof(d.value) AS kind, original.recipient_data->>d.key AS old
    FROM jsonb_each(coalesce(_details, '{}'::jsonb)) AS d ORDER BY d.key
  LOOP
    IF NOT coalesce(original.recipient_data, '{}'::jsonb) ? detail.key THEN
      RAISE EXCEPTION 'This certificate has no detail called %', left(detail.key, 60) USING ERRCODE = 'PT400';
    END IF;
    IF detail.kind <> 'string' OR char_length(detail.value) NOT BETWEEN 1 AND 500 THEN
      RAISE EXCEPTION 'Enter 1 to 500 characters for %', left(detail.key, 60) USING ERRCODE = 'PT400';
    END IF;
    CONTINUE WHEN detail.value = coalesce(detail.old, '');
    IF detail.old = original.recipient_name THEN
      RAISE EXCEPTION 'This detail is the person’s name. Correct the name instead.' USING ERRCODE = 'PT400';
    END IF;
    -- A line such as "Asha Rao has completed" cannot be used to put another person on the certificate.
    IF public.feature_on('identity_check') AND first_name = ANY (public.name_words(detail.old)) AND NOT EXISTS (
      SELECT 1 FROM unnest(public.name_words(detail.value)) AS w WHERE public.similar_word(first_name, w) OR w = (public.name_words(corrected))[1]) THEN
      RAISE EXCEPTION 'This looks like a different person. Revoke this certificate and issue a new one.' USING ERRCODE = 'PT409';
    END IF;
    changes := changes || jsonb_build_object('key', detail.key, 'old', detail.old, 'new', detail.value);
  END LOOP;

  IF corrected = original.recipient_name AND changes = '[]'::jsonb THEN
    RAISE EXCEPTION '%', CASE WHEN coalesce(_details, '{}'::jsonb) = '{}'::jsonb THEN 'The certificate already shows this name' ELSE 'The certificate already shows these details' END USING ERRCODE = 'PT400';
  END IF;
  -- Enough for a genuine mistake, too few to pass one certificate from person to person.
  IF (SELECT count(*) FROM public.certificate_lifecycle_events AS e
      WHERE e.certificate_id = original.id AND e.action = 'corrected') >= 3 THEN
    RAISE EXCEPTION 'This certificate has been corrected 3 times. Reissue it instead.' USING ERRCODE = 'PT409';
  END IF;
  -- A stored PDF still shows the old details, so it must be possible to draw a new one.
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
      || (SELECT coalesce(jsonb_object_agg(c.item->>'key', c.item->'new'), '{}'::jsonb) FROM jsonb_array_elements(changes) AS c(item))
  WHERE id = original.id;
  INSERT INTO public.certificate_lifecycle_events (id, organization_id, certificate_id, action, previous_status, reason, actor_id, previous_name, new_name, corrected_details)
  VALUES (_request_id, original.organization_id, original.id, 'corrected', original.status, note, actor, original.recipient_name, corrected, nullif(changes, '[]'::jsonb));
  RETURN _request_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.correct_certificate_name(_certificate_id uuid, _recipient_name text, _reason text, _request_id uuid)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.correct_certificate(_certificate_id, _recipient_name, '{}'::jsonb, _reason, _request_id);
$$;

-- Same as 20261231092000, and approving a request can correct the other details too.
DROP FUNCTION public.answer_certificate_report(uuid, boolean, text, text, uuid);
CREATE FUNCTION public.answer_certificate_report(_report_id uuid, _approve boolean, _name text, _reply text, _request_id uuid, _details jsonb DEFAULT '{}'::jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  report public.certificate_reports;
  certificate public.certificates;
  note text := nullif(btrim(_reply, E' \t\n\r'), '');
BEGIN
  SELECT r.* INTO report FROM public.certificate_reports AS r
  WHERE r.id = _report_id AND r.resolved_at IS NULL AND public.is_org_admin(auth.uid(), r.organization_id) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Message unavailable' USING ERRCODE = '42501'; END IF;
  IF NOT _approve AND note IS NULL THEN RAISE EXCEPTION 'Tell the recipient why' USING ERRCODE = 'PT400'; END IF;
  IF _approve THEN PERFORM public.correct_certificate(report.certificate_id, _name, _details, 'Requested by the recipient: ' || left(report.message, 460), _request_id); END IF;
  UPDATE public.certificate_reports SET resolved_at = now(), resolved_by = auth.uid(), reply = note,
    outcome = CASE WHEN _approve THEN 'approved' ELSE 'declined' END WHERE id = report.id;

  SELECT * INTO certificate FROM public.certificates WHERE id = report.certificate_id;
  IF certificate.status <> 'active' OR NOT coalesce(public.valid_email_address(btrim(certificate.recipient_email)), false)
    OR public.email_stopped(certificate.organization_id, certificate.recipient_email) THEN RETURN false; END IF;
  BEGIN
    INSERT INTO public.certificate_emails (certificate_id, organization_id, batch_id, email, kind, note, created_at)
    VALUES (certificate.id, certificate.organization_id, certificate.batch_id, btrim(certificate.recipient_email),
      CASE WHEN _approve THEN 'certificate' ELSE 'request_declined' END, note, clock_timestamp());
  EXCEPTION WHEN SQLSTATE 'PT409' OR SQLSTATE 'PT403' OR SQLSTATE 'PT429' OR unique_violation THEN RETURN false; -- over the free email limit
  END;
  RETURN true;
END;
$$;

-- Same as 20261231095000, with the corrected details and the person who did it. Support staff are not named to customers.
CREATE OR REPLACE FUNCTION public.get_certificate_lifecycle(_certificate_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'status', c.status, 'valid_until', c.valid_until,
    'events', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', e.id, 'action', e.action, 'reason', e.reason, 'actor_id', e.actor_id,
        'actor', CASE WHEN m.user_id IS NOT NULL THEN u.email WHEN s.user_id IS NOT NULL THEN 'Qertiva support' END,
        'previous_status', e.previous_status, 'occurred_at', e.occurred_at,
        'previous_name', e.previous_name, 'new_name', e.new_name, 'corrected_details', e.corrected_details,
        'previous_end', e.previous_end, 'new_end', e.new_end,
        'batch_status', CASE WHEN e.batch_id IS NOT NULL THEN coalesce(b.status, 'removed') END,
        'replacement_serial', r.serial_number, 'replacement_token', r.verification_token,
        'original_serial', original.serial_number
      ) ORDER BY e.occurred_at DESC, e.id)
      FROM public.certificate_lifecycle_events AS e
      LEFT JOIN public.certificate_batches AS b ON b.id = e.batch_id
      LEFT JOIN public.certificates AS r ON r.id = e.replacement_certificate_id
      LEFT JOIN public.certificates AS original ON original.id = e.certificate_id
      LEFT JOIN auth.users AS u ON u.id = e.actor_id
      LEFT JOIN public.organization_members AS m ON m.user_id = e.actor_id AND m.organization_id = e.organization_id
      LEFT JOIN public.support_staff AS s ON s.user_id = e.actor_id
      WHERE (e.certificate_id = c.id OR e.replacement_certificate_id = c.id)
        AND e.organization_id = c.organization_id
    ), '[]'::jsonb)
  )
  FROM public.certificates AS c
  WHERE c.id = _certificate_id AND c.status <> 'draft'
    AND public.is_org_admin(auth.uid(), c.organization_id);
$$;

REVOKE ALL ON FUNCTION public.keep_history_as_written(), public.correct_certificate(uuid, text, jsonb, text, uuid),
  public.answer_certificate_report(uuid, boolean, text, text, uuid, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.correct_certificate(uuid, text, jsonb, text, uuid),
  public.answer_certificate_report(uuid, boolean, text, text, uuid, jsonb) TO authenticated;
