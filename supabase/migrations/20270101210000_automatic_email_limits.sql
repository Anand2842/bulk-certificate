-- Automatic emails come with Growth and have limits. A certificate can be emailed at once on every plan.

-- The institute's office can get one email for each batch, not a copy of every email in it.
ALTER TABLE public.email_settings ADD COLUMN office_email text;

-- As before, plus the plan for sending at a chosen time.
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
  IF _send_at > now() AND NOT public.has_growth_plan(organization) THEN
    RAISE EXCEPTION 'Sending at a chosen time comes with the Growth plan. You can send now on every plan.' USING ERRCODE = 'PT403';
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

-- As before, and a reminder is looked at again just before it leaves.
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
  -- A reminder that waited can be out of date: the person has opened or shared the certificate, the issuer chose
  -- something else, or the end date moved. It was never sent, so it does not count as one.
  DELETE FROM public.certificate_emails AS e USING public.certificates AS c
  WHERE e.status = 'queued' AND e.kind IN ('unopened', 'share', 'ending') AND c.id = e.certificate_id AND (
    NOT public.has_growth_plan(e.organization_id)
    OR NOT public.feature_on(CASE e.kind WHEN 'ending' THEN 'end_date_reminders' ELSE 'email_automations' END)
    OR NOT EXISTS (SELECT 1 FROM public.email_settings AS s WHERE s.organization_id = e.organization_id
      AND CASE e.kind WHEN 'unopened' THEN s.remind_unopened WHEN 'share' THEN s.nudge_share ELSE s.remind_ending END)
    OR EXISTS (SELECT 1 FROM public.certificate_verifications AS v WHERE v.certificate_id = c.id AND v.event_type = ANY (
      CASE e.kind WHEN 'unopened' THEN ARRAY['certificate_view', 'certificate_download'] WHEN 'share' THEN ARRAY['linkedin', 'share'] END))
    OR (e.kind = 'ending' AND (c.valid_until IS NULL OR c.valid_until <= now() OR EXISTS (
      SELECT 1 FROM public.certificate_lifecycle_events AS l WHERE l.certificate_id = c.id AND l.action = 'extended' AND l.occurred_at > e.created_at))));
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

-- As before, but the three days are counted from when the last email left, not from when it was scheduled.
CREATE OR REPLACE FUNCTION public.queue_recipient_reminders()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE queued integer;
BEGIN
  IF NOT public.feature_on('email_automations') THEN RETURN 0; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('queue_recipient_reminders', 0));
  WITH people AS (
    SELECT c.id, c.organization_id, c.batch_id, btrim(c.recipient_email) AS email, s.remind_unopened, s.nudge_share,
      (SELECT max(coalesce(e.first_tried_at, greatest(e.created_at, e.send_after))) FROM public.certificate_emails AS e WHERE e.certificate_id = c.id AND e.status <> 'failed') AS last_email,
      (SELECT count(*) FROM public.certificate_emails AS e WHERE e.certificate_id = c.id AND e.kind = 'unopened') AS unopened_sent,
      EXISTS (SELECT 1 FROM public.certificate_emails AS e WHERE e.certificate_id = c.id AND e.kind = 'share') AS share_sent,
      EXISTS (SELECT 1 FROM public.certificate_emails AS e WHERE e.certificate_id = c.id AND e.kind = 'certificate' AND e.status IN ('sent', 'delivered')) AS was_sent,
      coalesce((SELECT array_agg(DISTINCT v.event_type) FROM public.certificate_verifications AS v WHERE v.certificate_id = c.id), '{}') AS did,
      (SELECT min(v.verified_at) FROM public.certificate_verifications AS v WHERE v.certificate_id = c.id AND v.event_type = 'certificate_download') AS downloaded
    FROM public.email_settings AS s JOIN public.certificates AS c ON c.organization_id = s.organization_id
    WHERE (s.remind_unopened OR s.nudge_share) AND public.has_growth_plan(s.organization_id)
      AND NOT EXISTS (SELECT 1 FROM public.email_suspensions AS x WHERE x.organization_id = s.organization_id)
      AND c.status = 'active' AND (c.valid_until IS NULL OR c.valid_until > now()) AND c.issued_at > now() - interval '60 days'
      AND public.valid_email_address(btrim(c.recipient_email)) AND NOT public.email_stopped(c.organization_id, c.recipient_email)
  ), due AS (
    SELECT p.*, CASE
      -- At most two, three days apart, to someone who has not opened their certificate.
      WHEN p.remind_unopened AND p.was_sent AND p.unopened_sent < 2 AND NOT p.did && ARRAY['certificate_view', 'certificate_download']
        AND p.last_email < now() - interval '3 days' THEN 'unopened'
      -- Once, a day after the download, to someone who has not shared.
      WHEN p.nudge_share AND NOT p.share_sent AND p.downloaded < now() - interval '1 day' AND NOT p.did && ARRAY['linkedin', 'share']
        AND coalesce(p.last_email < now() - interval '1 day', true) THEN 'share' END AS kind
    FROM people AS p
  ), one_each AS (
    -- Someone with three certificates gets one reminder in a run, not three.
    SELECT DISTINCT ON (d.organization_id, lower(d.email)) d.* FROM due AS d WHERE d.kind IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.certificate_emails AS e WHERE e.organization_id = d.organization_id AND lower(e.email) = lower(d.email)
        AND e.kind <> 'certificate' AND e.created_at > now() - interval '3 days')
    ORDER BY d.organization_id, lower(d.email), d.id
  )
  INSERT INTO public.certificate_emails (certificate_id, organization_id, batch_id, email, kind)
  SELECT id, organization_id, batch_id, email, kind FROM one_each;
  GET DIAGNOSTICS queued = ROW_COUNT;
  RETURN queued;
END;
$$;

-- As before, plus the office's address.
CREATE OR REPLACE FUNCTION public.save_email_settings(_organization_id uuid, _settings jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  chosen public.email_settings;
  asked public.email_settings := jsonb_populate_record(NULL::public.email_settings, _settings); -- only what changes now, so an old choice never stops another from being turned off
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.email_settings (organization_id) VALUES (_organization_id) ON CONFLICT DO NOTHING;
  SELECT * INTO chosen FROM public.email_settings WHERE organization_id = _organization_id FOR UPDATE;
  chosen := jsonb_populate_record(chosen, coalesce(_settings, '{}'::jsonb));
  chosen.office_email := lower(nullif(btrim(chosen.office_email), ''));
  IF chosen.office_email IS NOT NULL AND NOT public.valid_email_address(chosen.office_email) THEN RAISE EXCEPTION 'Enter a valid email address' USING ERRCODE = 'PT400'; END IF;
  IF _settings ? 'office_email' AND public.email_stopped(_organization_id, chosen.office_email) THEN
    RAISE EXCEPTION 'This address bounced, reported spam or asked for no more emails. Use another one.' USING ERRCODE = 'PT409';
  END IF;
  IF (asked.remind_unopened OR asked.nudge_share OR asked.monthly_report OR asked.remind_ending OR (_settings ? 'office_email' AND chosen.office_email IS NOT NULL)) AND NOT public.has_growth_plan(_organization_id) THEN
    RAISE EXCEPTION 'Automatic emails come with the Growth plan' USING ERRCODE = 'PT403';
  END IF;
  IF asked.weekly_report AND public.organization_plan(_organization_id) NOT IN ('institute', 'enterprise') THEN
    RAISE EXCEPTION 'The weekly report comes with the Institute plan' USING ERRCODE = 'PT403';
  END IF;
  UPDATE public.email_settings SET remind_unopened = chosen.remind_unopened, nudge_share = chosen.nudge_share, remind_ending = chosen.remind_ending,
    notify_ending = chosen.notify_ending, monthly_report = chosen.monthly_report, weekly_report = chosen.weekly_report, notify_leads = chosen.notify_leads,
    notify_scan_spike = chosen.notify_scan_spike, notify_delivery = chosen.notify_delivery, office_email = chosen.office_email, updated_at = now()
  WHERE organization_id = _organization_id;
END;
$$;

-- One email to the office when a whole batch has been emailed. It has numbers and no recipient's details.
CREATE FUNCTION public.queue_batch_copies()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE queued integer;
BEGIN
  IF NOT public.feature_on('email_automations') THEN RETURN 0; END IF;
  WITH recent AS (
    SELECT DISTINCT e.batch_id, e.organization_id, s.office_email FROM public.email_settings AS s JOIN public.certificate_emails AS e ON e.organization_id = s.organization_id
    WHERE s.office_email IS NOT NULL AND e.kind = 'certificate' AND e.batch_id IS NOT NULL AND e.first_tried_at > now() - interval '1 day'
      AND public.has_growth_plan(s.organization_id) AND NOT public.email_stopped(s.organization_id, s.office_email)
      AND NOT EXISTS (SELECT 1 FROM public.email_suspensions AS x WHERE x.organization_id = s.organization_id)
      AND NOT EXISTS (SELECT 1 FROM public.issuer_emails AS i WHERE i.dedupe = 'batch_copy:' || e.batch_id)
  )
  INSERT INTO public.issuer_emails (organization_id, kind, email, dedupe, data)
  SELECT r.organization_id, 'batch_copy', r.office_email, 'batch_copy:' || r.batch_id, jsonb_build_object('batch_id', r.batch_id, 'batch', b.name,
    'total', (SELECT count(*) FROM public.certificates AS c WHERE c.batch_id = r.batch_id AND c.status = 'active'),
    'sent', (SELECT count(DISTINCT e.certificate_id) FROM public.certificate_emails AS e WHERE e.batch_id = r.batch_id AND e.kind = 'certificate' AND e.status IN ('sent', 'delayed', 'delivered', 'complained')))
  FROM recent AS r JOIN public.certificate_batches AS b ON b.id = r.batch_id
  WHERE NOT EXISTS (SELECT 1 FROM public.certificate_emails AS e WHERE e.batch_id = r.batch_id AND e.kind = 'certificate' AND e.status IN ('queued', 'sending'))
    -- Emailing one certificate from a batch is not the batch.
    AND NOT EXISTS (SELECT 1 FROM public.certificates AS c WHERE c.batch_id = r.batch_id AND c.status = 'active' AND public.valid_email_address(btrim(c.recipient_email))
      AND c.recipient_name !~* '(://|www\.)' AND NOT public.email_stopped(c.organization_id, c.recipient_email)
      AND NOT EXISTS (SELECT 1 FROM public.certificate_emails AS e WHERE e.certificate_id = c.id AND e.kind = 'certificate'))
  ON CONFLICT (dedupe) DO NOTHING;
  GET DIAGNOSTICS queued = ROW_COUNT;
  RETURN queued;
END;
$$;
-- As before, plus the office's copy. The office has no account, so its stop link works the way a recipient's does.
CREATE OR REPLACE FUNCTION public.email_link_target(_token uuid)
RETURNS TABLE(organization_id uuid, certificate_id uuid, email text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT e.organization_id, e.certificate_id, lower(btrim(e.email)) FROM public.certificate_emails AS e WHERE e.id = _token
  UNION ALL
  SELECT c.organization_id, c.id, lower(btrim(c.recipient_email)) FROM public.certificates AS c WHERE c.recipient_token = _token AND c.status <> 'draft'
  UNION ALL
  (SELECT i.organization_id, c.id, lower(btrim(i.email)) FROM public.issuer_emails AS i JOIN public.certificates AS c ON c.batch_id = (i.data->>'batch_id')::uuid
    WHERE i.id = _token AND i.kind = 'batch_copy' ORDER BY c.id LIMIT 1);
$$;
REVOKE ALL ON FUNCTION public.queue_batch_copies() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.queue_batch_copies() TO service_role;

-- Closing an account also removes its email choices, its sending address and the emails written to its people.
CREATE FUNCTION public.delete_closed_email_settings()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE owned uuid[];
BEGIN
  SELECT array_agg(o.id) INTO owned FROM public.organizations AS o JOIN public.organizations AS closing ON closing.owner_id = o.owner_id WHERE closing.id = NEW.organization_id;
  DELETE FROM public.email_settings WHERE organization_id = ANY (owned);
  DELETE FROM public.email_senders WHERE organization_id = ANY (owned);
  DELETE FROM public.issuer_emails WHERE organization_id = ANY (owned);
  RETURN NEW;
END;
$$;
CREATE TRIGGER delete_closed_email_settings AFTER INSERT ON public.support_actions
  FOR EACH ROW WHEN (NEW.action = 'close_account') EXECUTE FUNCTION public.delete_closed_email_settings();
REVOKE ALL ON FUNCTION public.delete_closed_email_settings() FROM PUBLIC, anon, authenticated, service_role;
