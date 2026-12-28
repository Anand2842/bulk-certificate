-- One row per email to a recipient. The certificate-email function claims up to 100 at a
-- time. If it stops halfway, the same group is sent again with the same idempotency key,
-- so the provider does not deliver it twice.
CREATE TABLE public.certificate_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  certificate_id uuid NOT NULL REFERENCES public.certificates(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  batch_id uuid REFERENCES public.certificate_batches(id) ON DELETE CASCADE,
  email text NOT NULL,
  reply_to text,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN
    ('queued', 'sending', 'sent', 'delayed', 'failed', 'delivered', 'bounced', 'suppressed', 'complained')),
  detail text,
  group_id uuid,
  first_tried_at timestamptz,
  lease_until timestamptz,
  provider_id text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX certificate_emails_queue_idx ON public.certificate_emails(created_at) WHERE status = 'queued';
CREATE INDEX certificate_emails_group_idx ON public.certificate_emails(group_id) WHERE status = 'sending';
CREATE INDEX certificate_emails_certificate_idx ON public.certificate_emails(certificate_id, created_at DESC);
CREATE INDEX certificate_emails_batch_idx ON public.certificate_emails(batch_id);

-- Addresses that bounced for good or reported spam are never written to again.
CREATE TABLE public.email_suppressions (
  email text PRIMARY KEY,
  reason text NOT NULL CHECK (reason IN ('bounced', 'complained')),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.certificate_emails ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_suppressions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.certificate_emails, public.email_suppressions FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.certificate_emails TO authenticated;
CREATE POLICY "Members can view email delivery" ON public.certificate_emails FOR SELECT TO authenticated
USING (public.is_org_member(auth.uid(), organization_id));

CREATE FUNCTION public.valid_email_address(_email text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT coalesce(char_length(_email) <= 254 AND _email ~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]{1,64}@([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}$'
    AND _email !~ '(^\.|\.\.|\.@)', false);
$$;

-- Queue a batch, or one certificate. A batch skips anyone already written to. One
-- certificate can be sent again, to the same or a corrected address, three times a day.
CREATE FUNCTION public.queue_certificate_emails(
  _batch_id uuid DEFAULT NULL, _certificate_id uuid DEFAULT NULL, _email text DEFAULT NULL, _reply_to text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  organization uuid;
  single boolean := _certificate_id IS NOT NULL;
  address text := nullif(btrim(_email), '');
  reply text := nullif(btrim(_reply_to), '');
  result jsonb;
BEGIN
  IF (_batch_id IS NULL) = (_certificate_id IS NULL) THEN RAISE EXCEPTION 'Choose a batch or a certificate' USING ERRCODE = 'PT400'; END IF;
  organization := CASE WHEN single THEN (SELECT organization_id FROM public.certificates WHERE id = _certificate_id)
    ELSE (SELECT organization_id FROM public.certificate_batches WHERE id = _batch_id) END;
  IF organization IS NULL OR NOT (public.is_org_admin(auth.uid(), organization) OR public.is_support(auth.uid())) THEN
    RAISE EXCEPTION 'Certificates unavailable' USING ERRCODE = '42501';
  END IF;
  IF (SELECT s.state = 'held' FROM public.organizations AS o, public.free_allowance_state(o.owner_id, o.name) AS s WHERE o.id = organization) THEN
    RAISE EXCEPTION 'This account is being checked. Contact support to send email.' USING ERRCODE = 'PT409';
  END IF;
  IF (address IS NOT NULL AND NOT public.valid_email_address(address)) OR (reply IS NOT NULL AND NOT public.valid_email_address(reply)) THEN
    RAISE EXCEPTION 'Enter a valid email address' USING ERRCODE = 'PT400';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('emails:' || coalesce(_batch_id, _certificate_id)::text, 0));
  IF single AND address IS NOT NULL THEN
    UPDATE public.certificates SET recipient_email = address WHERE id = _certificate_id AND recipient_email IS DISTINCT FROM address;
  END IF;

  WITH picked AS (
    SELECT c.id, c.batch_id, btrim(c.recipient_email) AS email, CASE
      WHEN c.status <> 'active' OR c.valid_until <= now() THEN 'inactive'
      WHEN nullif(btrim(c.recipient_email), '') IS NULL THEN 'missing'
      -- A web address in the name would turn the message into someone's advert.
      WHEN NOT public.valid_email_address(btrim(c.recipient_email)) OR c.recipient_name ~* '(://|www\.)' THEN 'invalid'
      WHEN EXISTS (SELECT 1 FROM public.email_suppressions AS s WHERE s.email = lower(btrim(c.recipient_email))) THEN 'suppressed'
      WHEN CASE WHEN single
        THEN EXISTS (SELECT 1 FROM public.certificate_emails AS e WHERE e.certificate_id = c.id AND e.status IN ('queued', 'sending'))
          OR (SELECT count(*) FROM public.certificate_emails AS e WHERE e.certificate_id = c.id AND e.created_at > now() - interval '1 day') >= 3
        ELSE EXISTS (SELECT 1 FROM public.certificate_emails AS e WHERE e.certificate_id = c.id AND e.status <> 'failed') END THEN 'already'
      ELSE 'queued' END AS outcome
    FROM public.certificates AS c
    WHERE CASE WHEN single THEN c.id = _certificate_id ELSE c.batch_id = _batch_id END AND c.status <> 'draft'
  ), added AS (
    INSERT INTO public.certificate_emails (certificate_id, organization_id, batch_id, email, reply_to)
    SELECT p.id, organization, p.batch_id, p.email, reply FROM picked AS p WHERE p.outcome = 'queued'
    RETURNING 1
  )
  SELECT jsonb_build_object('queued', (SELECT count(*) FROM added),
    'already', count(*) FILTER (WHERE outcome = 'already'), 'missing', count(*) FILTER (WHERE outcome = 'missing'),
    'invalid', count(*) FILTER (WHERE outcome = 'invalid'), 'suppressed', count(*) FILTER (WHERE outcome = 'suppressed'),
    'inactive', count(*) FILTER (WHERE outcome = 'inactive'))
  INTO result FROM picked;
  RETURN result;
END;
$$;

-- The next group to send. A group whose sender stopped is returned again under its own ID
-- while the provider still remembers the key (24 hours). After that it is marked failed.
CREATE FUNCTION public.claim_certificate_emails()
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
      'org_name', b.org_name, 'org_logo_url', b.org_logo_url, 'color', o.brand_primary_color) ORDER BY e.id))
    FROM public.certificate_emails AS e
    JOIN public.certificates AS c ON c.id = e.certificate_id
    JOIN public.organizations AS o ON o.id = e.organization_id
    CROSS JOIN LATERAL public.get_org_branding_for_certificate(c.id) AS b
    WHERE e.group_id = work AND e.status = 'sending');
END;
$$;

CREATE FUNCTION public.finish_certificate_emails(_group_id uuid, _results jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.certificate_emails AS e SET
    status = CASE WHEN r.provider_id IS NULL THEN 'failed' ELSE 'sent' END,
    provider_id = r.provider_id, detail = left(r.detail, 300), lease_until = NULL, updated_at = now()
  FROM jsonb_to_recordset(_results) AS r(id uuid, provider_id text, detail text)
  WHERE e.id = r.id AND e.group_id = _group_id AND e.status = 'sending';
$$;

-- The provider refused the group for now (rate or daily limit), so nothing was sent.
CREATE FUNCTION public.release_certificate_emails(_group_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.certificate_emails SET status = 'queued', group_id = NULL, first_tried_at = NULL, lease_until = NULL, updated_at = now()
  WHERE group_id = _group_id AND status = 'sending';
$$;

-- Provider events arrive late, twice, or out of order. A row only ever moves forward.
CREATE FUNCTION public.record_email_event(_id uuid, _provider_id text, _status text, _detail text, _suppress boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  item public.certificate_emails;
  steps text[] := ARRAY['queued', 'sending', 'sent', 'delayed', 'failed', 'delivered', 'bounced', 'suppressed', 'complained'];
BEGIN
  SELECT * INTO item FROM public.certificate_emails WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF array_position(steps, _status) > array_position(steps, item.status) THEN
    UPDATE public.certificate_emails SET status = _status, provider_id = coalesce(provider_id, _provider_id),
      detail = left(_detail, 300), lease_until = NULL, updated_at = now() WHERE id = _id;
  END IF;
  IF _suppress THEN
    INSERT INTO public.email_suppressions (email, reason)
    VALUES (lower(item.email), CASE WHEN _status = 'complained' THEN 'complained' ELSE 'bounced' END) ON CONFLICT DO NOTHING;
  END IF;
  RETURN true;
END;
$$;

CREATE FUNCTION public.get_batch_email_status(_batch_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH latest AS (
    SELECT DISTINCT ON (e.certificate_id) e.status FROM public.certificate_emails AS e
    WHERE e.batch_id = _batch_id ORDER BY e.certificate_id, e.created_at DESC, e.id
  )
  SELECT jsonb_build_object(
    'with_address', (SELECT count(*) FROM public.certificates AS c WHERE c.batch_id = b.id AND c.status = 'active' AND nullif(btrim(c.recipient_email), '') IS NOT NULL),
    'statuses', (SELECT coalesce(jsonb_object_agg(s.status, s.n), '{}'::jsonb) FROM (SELECT status, count(*) AS n FROM latest GROUP BY status) AS s))
  FROM public.certificate_batches AS b
  WHERE b.id = _batch_id AND public.is_org_member(auth.uid(), b.organization_id);
$$;

REVOKE ALL ON FUNCTION public.valid_email_address(text), public.queue_certificate_emails(uuid, uuid, text, text),
  public.claim_certificate_emails(), public.finish_certificate_emails(uuid, jsonb), public.release_certificate_emails(uuid),
  public.record_email_event(uuid, text, text, text, boolean), public.get_batch_email_status(uuid)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.queue_certificate_emails(uuid, uuid, text, text), public.get_batch_email_status(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_certificate_emails(), public.finish_certificate_emails(uuid, jsonb), public.release_certificate_emails(uuid),
  public.record_email_event(uuid, text, text, text, boolean) TO service_role;
