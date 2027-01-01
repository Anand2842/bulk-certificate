-- Delivery numbers that count only what an email did, and stopping that follows the address the email went to.

-- As before, and a copy is not promised to an address that stopped these emails.
CREATE OR REPLACE FUNCTION public.queue_certificate_emails(
  _batch_id uuid DEFAULT NULL, _certificate_id uuid DEFAULT NULL, _email text DEFAULT NULL, _reply_to text DEFAULT NULL,
  _send_at timestamptz DEFAULT NULL, _cc text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  organization uuid;
  single boolean := _certificate_id IS NOT NULL;
  address text := nullif(btrim(_email), '');
  reply text := nullif(btrim(_reply_to), '');
  copy_to text := nullif(btrim(_cc), '');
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
  IF EXISTS (SELECT 1 FROM public.email_suspensions AS s WHERE s.organization_id = organization) THEN
    RAISE EXCEPTION 'Sending is paused because too many emails bounced or were reported as spam. Contact support.' USING ERRCODE = 'PT409';
  END IF;
  IF (address IS NOT NULL AND NOT public.valid_email_address(address)) OR (reply IS NOT NULL AND NOT public.valid_email_address(reply))
    OR (copy_to IS NOT NULL AND NOT public.valid_email_address(copy_to)) THEN
    RAISE EXCEPTION 'Enter a valid email address' USING ERRCODE = 'PT400';
  END IF;
  -- A copy of every email in a batch would fill that inbox.
  IF copy_to IS NOT NULL AND NOT single THEN RAISE EXCEPTION 'A copy can be sent for one certificate at a time' USING ERRCODE = 'PT400'; END IF;
  IF copy_to IS NOT NULL AND public.email_stopped(organization, copy_to) THEN
    RAISE EXCEPTION 'The address for the copy bounced, reported spam or asked for no more emails. Leave it out.' USING ERRCODE = 'PT409';
  END IF;
  IF _send_at IS NOT NULL AND (_send_at < now() - interval '5 minutes' OR _send_at > now() + interval '60 days') THEN
    RAISE EXCEPTION 'Choose a time in the next 60 days' USING ERRCODE = 'PT400';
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
      WHEN public.email_stopped(organization, c.recipient_email) THEN 'suppressed'
      WHEN CASE WHEN single
        THEN EXISTS (SELECT 1 FROM public.certificate_emails AS e WHERE e.certificate_id = c.id AND e.kind = 'certificate' AND e.status IN ('queued', 'sending'))
          OR (SELECT count(*) FROM public.certificate_emails AS e WHERE e.certificate_id = c.id AND e.kind = 'certificate' AND e.created_at > now() - interval '1 day') >= 3
        ELSE EXISTS (SELECT 1 FROM public.certificate_emails AS e WHERE e.certificate_id = c.id AND e.kind = 'certificate' AND e.status <> 'failed') END THEN 'already'
      ELSE 'queued' END AS outcome
    FROM public.certificates AS c
    WHERE CASE WHEN single THEN c.id = _certificate_id ELSE c.batch_id = _batch_id END AND c.status <> 'draft'
  ), added AS (
    INSERT INTO public.certificate_emails (certificate_id, organization_id, batch_id, email, reply_to, send_after, cc)
    SELECT p.id, organization, p.batch_id, p.email, reply, _send_at, copy_to FROM picked AS p WHERE p.outcome = 'queued'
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

-- As before, and people who stopped are also left out when a group is tried again.
CREATE OR REPLACE FUNCTION public.claim_certificate_emails()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE work uuid;
BEGIN
  UPDATE public.certificate_emails SET status = 'failed', detail = 'Sending was interrupted', lease_until = NULL, updated_at = now()
  WHERE status = 'sending' AND lease_until < now() AND first_tried_at < now() - interval '20 hours';

  -- After a long stop, such as before email was first set up, old news is not sent.
  UPDATE public.certificate_emails SET status = 'failed', detail = 'Waited too long to be sent', updated_at = now()
  WHERE status = 'queued' AND coalesce(send_after, created_at) < now() - interval '3 days';

  PERFORM pg_advisory_xact_lock(hashtextextended('claim_certificate_emails', 0));
  -- A certificate can be revoked, or its owner can stop emails, while an email waits for its time or for another try.
  UPDATE public.certificate_emails AS e SET status = CASE WHEN c.status = 'active' THEN 'suppressed' ELSE 'failed' END, lease_until = NULL,
    detail = CASE WHEN c.status = 'active' THEN 'This person stopped these emails' ELSE 'The certificate is no longer valid' END, updated_at = now()
  FROM public.certificates AS c WHERE c.id = e.certificate_id
    AND ((e.status = 'queued' AND (e.send_after IS NULL OR e.send_after <= now())) OR (e.status = 'sending' AND e.lease_until < now()))
    AND (c.status <> 'active' OR public.email_stopped(e.organization_id, e.email));
  UPDATE public.certificate_emails SET cc = NULL
  WHERE cc IS NOT NULL AND (status = 'queued' OR (status = 'sending' AND lease_until < now())) AND public.email_stopped(organization_id, cc);

  SELECT e.group_id INTO work FROM public.certificate_emails AS e
  WHERE e.status = 'sending' AND e.lease_until < now() ORDER BY e.first_tried_at LIMIT 1;
  IF work IS NOT NULL THEN
    UPDATE public.certificate_emails SET lease_until = now() + interval '3 minutes' WHERE group_id = work AND status = 'sending';
  ELSE
    work := gen_random_uuid();
    UPDATE public.certificate_emails AS e SET status = 'sending', group_id = work, first_tried_at = now(),
      lease_until = now() + interval '3 minutes', updated_at = now()
    WHERE e.id IN (SELECT q.id FROM public.certificate_emails AS q
      WHERE q.status = 'queued' AND (q.send_after IS NULL OR q.send_after <= now())
        AND NOT EXISTS (SELECT 1 FROM public.email_suspensions AS s WHERE s.organization_id = q.organization_id)
      ORDER BY q.created_at, q.id LIMIT 100);
    IF NOT FOUND THEN RETURN NULL; END IF;
  END IF;

  RETURN (SELECT jsonb_build_object('group_id', work, 'emails', jsonb_agg(jsonb_build_object(
      'id', e.id, 'email', e.email, 'reply_to', e.reply_to, 'recipient_name', c.recipient_name,
      'recipient_token', c.recipient_token, 'code', c.serial_number, 'valid_until', c.valid_until, 'language', c.language,
      'kind', e.kind, 'days_left', e.days_left, 'note', e.note, 'cc', e.cc,
      'sender', (SELECT s.local_part || '@' || s.domain FROM public.email_senders AS s WHERE s.organization_id = e.organization_id
        AND s.status = 'verified' AND public.feature_on('email_senders') AND public.has_growth_plan(e.organization_id)),
      -- Fixed when the email is queued: a retry must send the provider the same words.
      'corrected', EXISTS (SELECT 1 FROM public.certificate_lifecycle_events AS l
        WHERE l.certificate_id = c.id AND l.action = 'corrected' AND l.occurred_at < e.created_at),
      'org_name', b.org_name, 'org_logo_url', b.org_logo_url, 'color', o.brand_primary_color,
      'show_qertiva', NOT public.has_growth_plan(e.organization_id)) ORDER BY e.id))
    FROM public.certificate_emails AS e
    JOIN public.certificates AS c ON c.id = e.certificate_id
    JOIN public.organizations AS o ON o.id = e.organization_id
    CROSS JOIN LATERAL public.get_org_branding_for_certificate(c.id) AS b
    WHERE e.group_id = work AND e.status = 'sending');
END;
$$;

-- Each person once. Someone counts as having opened the email if the email service said so, or if they
-- opened their certificate after it left. A visit from a link shared another way, before it or without it, is not counted.
CREATE OR REPLACE FUNCTION public.get_batch_email_report(_batch_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH latest AS (
    SELECT DISTINCT ON (e.certificate_id) e.*, e.status IN ('sent', 'delayed', 'delivered', 'complained') AS reached
    FROM public.certificate_emails AS e
    WHERE e.batch_id = _batch_id AND e.kind = 'certificate' ORDER BY e.certificate_id, e.created_at DESC, e.id
  ), people AS (
    SELECT l.*, l.reached AND EXISTS (SELECT 1 FROM public.certificate_verifications AS v
      WHERE v.certificate_id = l.certificate_id AND v.event_type = 'certificate_view'
        AND v.verified_at >= (SELECT min(f.first_tried_at) FROM public.certificate_emails AS f WHERE f.certificate_id = l.certificate_id
          AND f.kind = 'certificate' AND f.status IN ('sent', 'delayed', 'delivered', 'complained'))) AS visited
    FROM latest AS l
  ), unwritten AS (
    -- Valid certificates with an address that no email has gone to.
    SELECT public.email_stopped(c.organization_id, c.recipient_email) AS blocked FROM public.certificates AS c
    WHERE c.batch_id = _batch_id AND c.status = 'active' AND nullif(btrim(c.recipient_email), '') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.certificate_emails AS e WHERE e.certificate_id = c.id AND e.kind = 'certificate' AND e.status <> 'failed')
  )
  SELECT jsonb_build_object(
    'sent', count(l.id) FILTER (WHERE l.reached OR l.status = 'bounced'),
    'delivered', count(l.id) FILTER (WHERE l.status IN ('delivered', 'complained')),
    'bounced', count(l.id) FILTER (WHERE l.status = 'bounced'),
    'complained', count(l.id) FILTER (WHERE l.status = 'complained'),
    'unwritten', (SELECT count(*) FROM unwritten AS u WHERE NOT u.blocked),
    'blocked', (SELECT count(*) FROM unwritten AS u WHERE u.blocked),
    'scheduled', count(l.id) FILTER (WHERE l.status = 'queued' AND l.send_after > now()),
    'scheduled_for', min(l.send_after) FILTER (WHERE l.status = 'queued' AND l.send_after > now()),
    'reminders', (SELECT count(*) FROM public.certificate_emails AS e WHERE e.batch_id = _batch_id AND e.kind <> 'certificate'),
    'suspended', EXISTS (SELECT 1 FROM public.email_suspensions AS s WHERE s.organization_id = b.organization_id))
    -- Like the other opens and clicks, these come with Growth.
    || CASE WHEN public.has_growth_plan(b.organization_id) THEN jsonb_build_object(
      'opened', count(l.id) FILTER (WHERE (l.reached AND l.opened_at IS NOT NULL) OR l.visited),
      'clicked', count(l.id) FILTER (WHERE (l.reached AND l.clicked_at IS NOT NULL) OR l.visited)) ELSE '{}'::jsonb END
  FROM public.certificate_batches AS b LEFT JOIN people AS l ON true
  WHERE b.id = _batch_id AND public.is_org_member(auth.uid(), b.organization_id) GROUP BY b.id;
$$;

-- Who a stop link is for. The link in an email carries that email's ID, so it stops the address the email
-- went to even after the issuer corrects it. A recipient's certificate link stops the address on the certificate now.
CREATE FUNCTION public.email_link_target(_token uuid)
RETURNS TABLE(organization_id uuid, certificate_id uuid, email text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT e.organization_id, e.certificate_id, lower(btrim(e.email)) FROM public.certificate_emails AS e WHERE e.id = _token
  UNION ALL
  SELECT c.organization_id, c.id, lower(btrim(c.recipient_email)) FROM public.certificates AS c WHERE c.recipient_token = _token AND c.status <> 'draft';
$$;
CREATE OR REPLACE FUNCTION public.get_email_choice(_token uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('org_name', b.org_name, 'show_qertiva', NOT public.has_growth_plan(t.organization_id),
    'stopped', EXISTS (SELECT 1 FROM public.email_opt_outs AS o WHERE o.organization_id = t.organization_id AND o.email = t.email))
  FROM public.email_link_target(_token) AS t CROSS JOIN LATERAL public.get_org_branding_for_certificate(t.certificate_id) AS b;
$$;
CREATE OR REPLACE FUNCTION public.stop_certificate_emails(_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.email_opt_outs (organization_id, email)
  SELECT t.organization_id, t.email FROM public.email_link_target(_token) AS t WHERE t.email <> ''
  ON CONFLICT DO NOTHING;
  RETURN EXISTS (SELECT 1 FROM public.email_link_target(_token) AS t JOIN public.email_opt_outs AS o ON o.organization_id = t.organization_id AND o.email = t.email);
END;
$$;
REVOKE ALL ON FUNCTION public.email_link_target(uuid) FROM PUBLIC, anon, authenticated, service_role;
