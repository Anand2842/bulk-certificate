-- One row per WhatsApp message to a recipient. Unlike the email provider, WhatsApp has no
-- idempotency key. A message whose outcome is unknown is marked "unconfirmed" and is never
-- sent again by itself.
ALTER TABLE public.certificates ADD COLUMN recipient_phone text CHECK (char_length(recipient_phone) <= 40);

CREATE TABLE public.certificate_whatsapp (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  certificate_id uuid NOT NULL REFERENCES public.certificates(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  batch_id uuid REFERENCES public.certificate_batches(id) ON DELETE CASCADE,
  phone text NOT NULL,
  -- Who confirmed that the recipient agreed to be messaged. created_at says when.
  consent_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN
    ('queued', 'sending', 'unconfirmed', 'sent', 'failed', 'delivered', 'read')),
  detail text,
  group_id uuid,
  lease_until timestamptz,
  provider_id text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX certificate_whatsapp_queue_idx ON public.certificate_whatsapp(created_at) WHERE status = 'queued';
CREATE INDEX certificate_whatsapp_group_idx ON public.certificate_whatsapp(group_id) WHERE status = 'sending';
CREATE INDEX certificate_whatsapp_certificate_idx ON public.certificate_whatsapp(certificate_id, created_at DESC);
CREATE INDEX certificate_whatsapp_batch_idx ON public.certificate_whatsapp(batch_id);
CREATE INDEX certificate_whatsapp_provider_idx ON public.certificate_whatsapp(provider_id);

-- Numbers that replied STOP or blocked us are never written to again, by any issuer.
CREATE TABLE public.whatsapp_opt_outs (
  phone text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.certificate_whatsapp ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_opt_outs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.certificate_whatsapp, public.whatsapp_opt_outs FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.certificate_whatsapp TO authenticated;
CREATE POLICY "Members and support can view WhatsApp delivery" ON public.certificate_whatsapp FOR SELECT TO authenticated
USING (public.is_org_member(auth.uid(), organization_id) OR public.am_i_support());

-- A number as people type it, in the form +919876543210. A number without a country code is
-- taken as an Indian mobile. Anything unclear gives NULL, so it never reaches a stranger.
CREATE FUNCTION public.whatsapp_number(_phone text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN n ~ '^(\+91|0091|91|0)?[6-9][0-9]{9}$' THEN '+91' || right(n, 10)
    WHEN n ~ '^\+[1-9][0-9]{7,14}$' AND n !~ '^\+91' THEN n
  END
  FROM (SELECT regexp_replace(_phone, '[[:space:]().-]', '', 'g') AS n) AS cleaned;
$$;

-- Same as before, and now keeps the phone number. A reissue takes it from the original.
CREATE OR REPLACE FUNCTION public.issue_queued_certificates(_batch_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.certificates (
    organization_id, template_id, batch_id, serial_number, recipient_name, recipient_email, recipient_phone,
    recipient_data, verification_fields, status, issued_at, created_at
  )
  SELECT b.organization_id, d.template_id, b.id, r.item->>'serial_number', r.item->>'recipient_name',
    nullif(r.item->>'recipient_email', ''),
    coalesce(left(nullif(btrim(r.item->>'recipient_phone'), ''), 40), (
      SELECT original.recipient_phone FROM public.certificate_lifecycle_events AS e
      JOIN public.certificates AS original ON original.id = e.certificate_id
      WHERE e.batch_id = b.id AND e.action = 'reissue_requested' LIMIT 1)),
    r.item->'recipient_data', d.verification_fields, 'active',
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

-- Queue a batch, or one certificate. A batch skips anyone already written to. One
-- certificate can be sent again, to the same or a corrected number, three times a day.
CREATE FUNCTION public.queue_certificate_whatsapp(
  _batch_id uuid DEFAULT NULL, _certificate_id uuid DEFAULT NULL, _phone text DEFAULT NULL, _consent boolean DEFAULT false
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  organization uuid;
  single boolean := _certificate_id IS NOT NULL;
  number text := nullif(btrim(_phone), '');
  result jsonb;
BEGIN
  IF (_batch_id IS NULL) = (_certificate_id IS NULL) THEN RAISE EXCEPTION 'Choose a batch or a certificate' USING ERRCODE = 'PT400'; END IF;
  organization := CASE WHEN single THEN (SELECT organization_id FROM public.certificates WHERE id = _certificate_id)
    ELSE (SELECT organization_id FROM public.certificate_batches WHERE id = _batch_id) END;
  IF organization IS NULL OR NOT (public.is_org_admin(auth.uid(), organization) OR public.is_support(auth.uid())) THEN
    RAISE EXCEPTION 'Certificates unavailable' USING ERRCODE = '42501';
  END IF;
  IF _consent IS NOT TRUE THEN
    RAISE EXCEPTION 'Confirm that the recipients agreed to get WhatsApp messages' USING ERRCODE = 'PT400';
  END IF;
  IF (SELECT s.state = 'held' FROM public.organizations AS o, public.free_allowance_state(o.owner_id, o.name) AS s WHERE o.id = organization) THEN
    RAISE EXCEPTION 'This account is being checked. Contact support to send WhatsApp messages.' USING ERRCODE = 'PT409';
  END IF;
  IF number IS NOT NULL AND public.whatsapp_number(number) IS NULL THEN
    RAISE EXCEPTION 'Enter a valid mobile number, with its country code if it is not Indian' USING ERRCODE = 'PT400';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('whatsapp:' || coalesce(_batch_id, _certificate_id)::text, 0));
  IF single AND number IS NOT NULL THEN
    UPDATE public.certificates SET recipient_phone = public.whatsapp_number(number)
    WHERE id = _certificate_id AND recipient_phone IS DISTINCT FROM public.whatsapp_number(number);
  END IF;

  WITH picked AS (
    SELECT c.id, c.batch_id, n.phone, CASE
      WHEN c.status <> 'active' OR c.valid_until <= now() THEN 'inactive'
      WHEN nullif(btrim(c.recipient_phone), '') IS NULL THEN 'missing'
      -- A web address in the name would turn the message into someone's advert.
      WHEN n.phone IS NULL OR c.recipient_name ~* '(://|www\.)' THEN 'invalid'
      WHEN EXISTS (SELECT 1 FROM public.whatsapp_opt_outs AS s WHERE s.phone = n.phone) THEN 'stopped'
      WHEN CASE WHEN single
        THEN EXISTS (SELECT 1 FROM public.certificate_whatsapp AS m WHERE m.certificate_id = c.id AND m.status IN ('queued', 'sending'))
          OR (SELECT count(*) FROM public.certificate_whatsapp AS m WHERE m.certificate_id = c.id AND m.created_at > now() - interval '1 day') >= 3
        ELSE EXISTS (SELECT 1 FROM public.certificate_whatsapp AS m WHERE m.certificate_id = c.id AND m.status <> 'failed') END THEN 'already'
      ELSE 'queued' END AS outcome
    FROM public.certificates AS c
    CROSS JOIN LATERAL (SELECT public.whatsapp_number(c.recipient_phone) AS phone) AS n
    WHERE CASE WHEN single THEN c.id = _certificate_id ELSE c.batch_id = _batch_id END AND c.status <> 'draft'
  ), added AS (
    INSERT INTO public.certificate_whatsapp (certificate_id, organization_id, batch_id, phone, consent_by)
    SELECT p.id, organization, p.batch_id, p.phone, auth.uid() FROM picked AS p WHERE p.outcome = 'queued'
    RETURNING 1
  )
  SELECT jsonb_build_object('queued', (SELECT count(*) FROM added),
    'already', count(*) FILTER (WHERE outcome = 'already'), 'missing', count(*) FILTER (WHERE outcome = 'missing'),
    'invalid', count(*) FILTER (WHERE outcome = 'invalid'), 'stopped', count(*) FILTER (WHERE outcome = 'stopped'),
    'inactive', count(*) FILTER (WHERE outcome = 'inactive'))
  INTO result FROM picked;
  RETURN result;
END;
$$;

-- The next 20 to send. If the last sender stopped halfway, its messages may have gone out.
CREATE FUNCTION public.claim_certificate_whatsapp()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE work uuid := gen_random_uuid();
BEGIN
  UPDATE public.certificate_whatsapp SET status = 'unconfirmed', detail = 'Sending was interrupted', lease_until = NULL, updated_at = now()
  WHERE status = 'sending' AND lease_until < now();

  PERFORM pg_advisory_xact_lock(hashtextextended('claim_certificate_whatsapp', 0));
  -- Someone may have replied STOP, or a certificate may have been revoked, since it was queued.
  UPDATE public.certificate_whatsapp AS m SET status = 'failed', updated_at = now(),
    detail = CASE WHEN c.status = 'active' THEN 'This person asked not to be messaged' ELSE 'The certificate is no longer valid' END
  FROM public.certificates AS c
  WHERE m.status = 'queued' AND c.id = m.certificate_id
    AND (c.status <> 'active' OR EXISTS (SELECT 1 FROM public.whatsapp_opt_outs AS s WHERE s.phone = m.phone));

  UPDATE public.certificate_whatsapp SET status = 'sending', group_id = work,
    lease_until = now() + interval '3 minutes', updated_at = now()
  WHERE id IN (SELECT q.id FROM public.certificate_whatsapp AS q WHERE q.status = 'queued' ORDER BY q.created_at, q.id LIMIT 20);
  IF NOT FOUND THEN RETURN NULL; END IF;

  RETURN (SELECT jsonb_build_object('group_id', work, 'messages', jsonb_agg(jsonb_build_object(
      'id', m.id, 'phone', m.phone, 'recipient_name', c.recipient_name,
      'recipient_token', c.recipient_token, 'code', c.serial_number, 'org_name', b.org_name) ORDER BY m.created_at, m.id))
    FROM public.certificate_whatsapp AS m
    JOIN public.certificates AS c ON c.id = m.certificate_id
    CROSS JOIN LATERAL public.get_org_branding_for_certificate(c.id) AS b
    WHERE m.group_id = work AND m.status = 'sending');
END;
$$;

-- Each result is sent, failed, unconfirmed, or queued (refused for now, so nothing was sent).
CREATE FUNCTION public.finish_certificate_whatsapp(_group_id uuid, _results jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.certificate_whatsapp AS m SET status = r.status, provider_id = r.provider_id,
    detail = left(r.detail, 300), lease_until = NULL, updated_at = now()
  FROM jsonb_to_recordset(_results) AS r(id uuid, status text, provider_id text, detail text)
  WHERE m.id = r.id AND m.group_id = _group_id AND m.status = 'sending';
$$;

-- Delivery events arrive late, twice, or out of order. A row only ever moves forward.
CREATE FUNCTION public.record_whatsapp_events(_events jsonb, _stopped text[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  event record;
  item public.certificate_whatsapp;
  steps text[] := ARRAY['queued', 'sending', 'unconfirmed', 'sent', 'failed', 'delivered', 'read'];
BEGIN
  INSERT INTO public.whatsapp_opt_outs (phone) SELECT DISTINCT unnest(_stopped) ON CONFLICT DO NOTHING;
  FOR event IN SELECT * FROM jsonb_to_recordset(_events) AS e(id uuid, provider_id text, status text, detail text, stop boolean) LOOP
    SELECT * INTO item FROM public.certificate_whatsapp AS m
    WHERE m.id = event.id OR (event.id IS NULL AND m.provider_id = event.provider_id) FOR UPDATE;
    CONTINUE WHEN NOT FOUND;
    IF array_position(steps, event.status) > array_position(steps, item.status) THEN
      UPDATE public.certificate_whatsapp SET status = event.status, provider_id = coalesce(provider_id, event.provider_id),
        detail = left(event.detail, 300), lease_until = NULL, updated_at = now() WHERE id = item.id;
    END IF;
    IF event.stop THEN INSERT INTO public.whatsapp_opt_outs (phone) VALUES (item.phone) ON CONFLICT DO NOTHING; END IF;
  END LOOP;
END;
$$;

CREATE FUNCTION public.get_batch_whatsapp_status(_batch_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH latest AS (
    SELECT DISTINCT ON (m.certificate_id) m.status FROM public.certificate_whatsapp AS m
    WHERE m.batch_id = _batch_id ORDER BY m.certificate_id, m.created_at DESC, m.id
  )
  SELECT jsonb_build_object(
    'with_number', (SELECT count(*) FROM public.certificates AS c WHERE c.batch_id = b.id AND c.status = 'active' AND nullif(btrim(c.recipient_phone), '') IS NOT NULL),
    'statuses', (SELECT coalesce(jsonb_object_agg(s.status, s.n), '{}'::jsonb) FROM (SELECT status, count(*) AS n FROM latest GROUP BY status) AS s))
  FROM public.certificate_batches AS b
  WHERE b.id = _batch_id AND public.is_org_member(auth.uid(), b.organization_id);
$$;

REVOKE ALL ON FUNCTION public.whatsapp_number(text), public.queue_certificate_whatsapp(uuid, uuid, text, boolean),
  public.claim_certificate_whatsapp(), public.finish_certificate_whatsapp(uuid, jsonb),
  public.record_whatsapp_events(jsonb, text[]), public.get_batch_whatsapp_status(uuid)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.queue_certificate_whatsapp(uuid, uuid, text, boolean), public.get_batch_whatsapp_status(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_certificate_whatsapp(), public.finish_certificate_whatsapp(uuid, jsonb),
  public.record_whatsapp_events(jsonb, text[]) TO service_role;
