-- More than one kind of email about a certificate, sent now or later, that a recipient can stop.
ALTER TABLE public.certificate_emails
  ADD COLUMN kind text NOT NULL DEFAULT 'certificate'
    CHECK (kind IN ('certificate', 'unopened', 'share', 'ending', 'request_declined')),
  ADD COLUMN days_left integer,
  ADD COLUMN note text CHECK (char_length(note) <= 500),
  ADD COLUMN cc text,
  ADD COLUMN send_after timestamptz,
  ADD COLUMN opened_at timestamptz,
  ADD COLUMN clicked_at timestamptz;

-- Someone who stops an institute's emails gets none about any of its certificates, now or later.
CREATE TABLE public.email_opt_outs (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, email)
);
-- Sending stops when too many people report an organisation's emails or too many addresses do not exist.
CREATE TABLE public.email_suspensions (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.email_settings (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  remind_unopened boolean NOT NULL DEFAULT false,
  nudge_share boolean NOT NULL DEFAULT false,
  remind_ending boolean NOT NULL DEFAULT false,
  notify_ending boolean NOT NULL DEFAULT true,
  monthly_report boolean NOT NULL DEFAULT false,
  weekly_report boolean NOT NULL DEFAULT false, -- Institute and above
  notify_leads boolean NOT NULL DEFAULT true,
  notify_scan_spike boolean NOT NULL DEFAULT true,
  notify_delivery boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- An issuer's own sending domain. Emails use it only while the provider says it is verified.
CREATE TABLE public.email_senders (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  domain text NOT NULL UNIQUE CHECK (domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$'),
  local_part text NOT NULL CHECK (local_part ~ '^[a-z0-9][a-z0-9._-]{0,62}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'failed')),
  records jsonb NOT NULL DEFAULT '[]'::jsonb,
  provider_id text NOT NULL,
  checked_at timestamptz,
  tested_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Emails to the issuer: a new enquiry, end dates, the monthly report. `dedupe` stops the same news going twice.
CREATE TABLE public.issuer_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('lead', 'ending', 'monthly_report', 'scan_spike', 'delivery_problem', 'correction_request', 'offer_removed', 'email_suspended')),
  email text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  dedupe text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN
    ('queued', 'sending', 'sent', 'delayed', 'failed', 'delivered', 'bounced', 'suppressed', 'complained')),
  detail text,
  group_id uuid,
  first_tried_at timestamptz,
  lease_until timestamptz,
  provider_id text,
  opened_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX issuer_emails_queue_idx ON public.issuer_emails(created_at) WHERE status IN ('queued', 'sending');
CREATE INDEX issuer_emails_organization_idx ON public.issuer_emails(organization_id, created_at DESC);
CREATE INDEX certificate_emails_kind_idx ON public.certificate_emails(certificate_id, kind);

ALTER TABLE public.email_opt_outs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_suspensions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_senders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.issuer_emails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_opt_outs, public.email_suspensions, public.email_settings, public.email_senders, public.issuer_emails
FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.email_stopped(_organization_id uuid, _email text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.email_suppressions AS s WHERE s.email = lower(btrim(_email)))
    OR EXISTS (SELECT 1 FROM public.email_opt_outs AS o WHERE o.organization_id = _organization_id AND o.email = lower(btrim(_email)));
$$;

-- As before, plus a time to send, a copy for one certificate, and people who asked for no more emails.
DROP FUNCTION public.queue_certificate_emails(uuid, uuid, text, text);
CREATE FUNCTION public.queue_certificate_emails(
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

-- Emails that have not left yet can be called back, for a batch scheduled by mistake.
CREATE FUNCTION public.cancel_scheduled_emails(_batch_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE cancelled integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.certificate_batches AS b WHERE b.id = _batch_id AND public.is_org_admin(auth.uid(), b.organization_id)) THEN
    RAISE EXCEPTION 'Certificates unavailable' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.certificate_emails WHERE batch_id = _batch_id AND status = 'queued' AND send_after > now();
  GET DIAGNOSTICS cancelled = ROW_COUNT;
  RETURN cancelled;
END;
$$;

-- As before, plus the kind of email, its time, the issuer's own sender, and a last check that it should still go.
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
  SELECT e.group_id INTO work FROM public.certificate_emails AS e
  WHERE e.status = 'sending' AND e.lease_until < now() ORDER BY e.first_tried_at LIMIT 1;
  IF work IS NOT NULL THEN
    UPDATE public.certificate_emails SET lease_until = now() + interval '3 minutes' WHERE group_id = work AND status = 'sending';
  ELSE
    -- A certificate can be revoked, or its owner can stop emails, while an email waits.
    UPDATE public.certificate_emails AS e SET status = CASE WHEN c.status = 'active' THEN 'suppressed' ELSE 'failed' END,
      detail = CASE WHEN c.status = 'active' THEN 'This person stopped these emails' ELSE 'The certificate is no longer valid' END, updated_at = now()
    FROM public.certificates AS c WHERE c.id = e.certificate_id AND e.status = 'queued' AND (e.send_after IS NULL OR e.send_after <= now())
      AND (c.status <> 'active' OR public.email_stopped(e.organization_id, e.email));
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

-- As before, for emails to the issuer as well.
CREATE OR REPLACE FUNCTION public.record_email_event(_id uuid, _provider_id text, _status text, _detail text, _suppress boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  item public.certificate_emails;
  address text;
  steps text[] := ARRAY['queued', 'sending', 'sent', 'delayed', 'failed', 'delivered', 'bounced', 'suppressed', 'complained'];
BEGIN
  SELECT * INTO item FROM public.certificate_emails WHERE id = _id FOR UPDATE;
  IF FOUND THEN
    address := item.email;
    IF array_position(steps, _status) > array_position(steps, item.status) THEN
      UPDATE public.certificate_emails SET status = _status, provider_id = coalesce(provider_id, _provider_id),
        detail = left(_detail, 300), lease_until = NULL, updated_at = now() WHERE id = _id;
    END IF;
  ELSE
    UPDATE public.issuer_emails SET provider_id = coalesce(provider_id, _provider_id), lease_until = NULL,
      detail = CASE WHEN array_position(steps, _status) > array_position(steps, status) THEN left(_detail, 300) ELSE detail END,
      status = CASE WHEN array_position(steps, _status) > array_position(steps, status) THEN _status ELSE status END
    WHERE id = _id RETURNING email INTO address;
    IF address IS NULL THEN RETURN false; END IF;
  END IF;
  IF _suppress THEN
    INSERT INTO public.email_suppressions (email, reason)
    VALUES (lower(address), CASE WHEN _status = 'complained' THEN 'complained' ELSE 'bounced' END) ON CONFLICT DO NOTHING;
  END IF;
  RETURN true;
END;
$$;

-- As before. A reminder does not change what happened to the certificate's own email.
CREATE OR REPLACE FUNCTION public.get_batch_email_status(_batch_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH latest AS (
    SELECT DISTINCT ON (e.certificate_id) e.status FROM public.certificate_emails AS e
    WHERE e.batch_id = _batch_id AND e.kind = 'certificate' ORDER BY e.certificate_id, e.created_at DESC, e.id
  )
  SELECT jsonb_build_object(
    'with_address', (SELECT count(*) FROM public.certificates AS c WHERE c.batch_id = b.id AND c.status = 'active' AND nullif(btrim(c.recipient_email), '') IS NOT NULL),
    'statuses', (SELECT coalesce(jsonb_object_agg(s.status, s.n), '{}'::jsonb) FROM (SELECT status, count(*) AS n FROM latest GROUP BY status) AS s))
  FROM public.certificate_batches AS b
  WHERE b.id = _batch_id AND public.is_org_member(auth.uid(), b.organization_id);
$$;

-- Opens are counted from the recipient's page as well. Some mail apps open every picture by themselves.
CREATE FUNCTION public.record_email_activity(_id uuid, _activity text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.certificate_emails SET opened_at = coalesce(opened_at, now()),
    clicked_at = CASE WHEN _activity = 'clicked' THEN coalesce(clicked_at, now()) ELSE clicked_at END
  WHERE id = _id AND _activity IN ('opened', 'clicked');
  UPDATE public.issuer_emails SET opened_at = coalesce(opened_at, now()) WHERE id = _id AND _activity IN ('opened', 'clicked');
$$;

-- What a batch's email did, for each person once, and what waits to be sent.
CREATE FUNCTION public.get_batch_email_report(_batch_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH latest AS (
    SELECT DISTINCT ON (e.certificate_id) e.*, EXISTS (SELECT 1 FROM public.certificate_verifications AS v
      WHERE v.certificate_id = e.certificate_id AND v.event_type = 'certificate_view') AS visited
    FROM public.certificate_emails AS e
    WHERE e.batch_id = _batch_id AND e.kind = 'certificate' ORDER BY e.certificate_id, e.created_at DESC, e.id
  )
  SELECT jsonb_build_object(
    'sent', count(l.id) FILTER (WHERE l.status IN ('sent', 'delayed', 'delivered', 'bounced', 'complained')),
    'delivered', count(l.id) FILTER (WHERE l.status IN ('delivered', 'complained')),
    'bounced', count(l.id) FILTER (WHERE l.status = 'bounced'),
    'complained', count(l.id) FILTER (WHERE l.status = 'complained'),
    'opened', count(l.id) FILTER (WHERE l.opened_at IS NOT NULL OR l.visited),
    'clicked', count(l.id) FILTER (WHERE l.clicked_at IS NOT NULL OR l.visited),
    'scheduled', count(l.id) FILTER (WHERE l.status = 'queued' AND l.send_after > now()),
    'scheduled_for', min(l.send_after) FILTER (WHERE l.status = 'queued' AND l.send_after > now()),
    'reminders', (SELECT count(*) FROM public.certificate_emails AS e WHERE e.batch_id = _batch_id AND e.kind <> 'certificate'),
    'suspended', EXISTS (SELECT 1 FROM public.email_suspensions AS s WHERE s.organization_id = b.organization_id))
  FROM public.certificate_batches AS b LEFT JOIN latest AS l ON true
  WHERE b.id = _batch_id AND public.is_org_member(auth.uid(), b.organization_id) GROUP BY b.id;
$$;

-- The link at the foot of every email, and the button mail apps show for the same thing.
CREATE FUNCTION public.get_email_choice(_token uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('org_name', b.org_name, 'show_qertiva', NOT public.has_growth_plan(c.organization_id),
    'stopped', EXISTS (SELECT 1 FROM public.email_opt_outs AS o WHERE o.organization_id = c.organization_id AND o.email = lower(btrim(c.recipient_email))))
  FROM public.certificates AS c CROSS JOIN LATERAL public.get_org_branding_for_certificate(c.id) AS b
  WHERE c.recipient_token = _token AND c.status <> 'draft';
$$;
CREATE FUNCTION public.stop_certificate_emails(_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.email_opt_outs (organization_id, email)
  SELECT c.organization_id, lower(btrim(c.recipient_email)) FROM public.certificates AS c
  WHERE c.recipient_token = _token AND c.status <> 'draft' AND nullif(btrim(c.recipient_email), '') IS NOT NULL
  ON CONFLICT DO NOTHING;
  RETURN EXISTS (SELECT 1 FROM public.certificates AS c JOIN public.email_opt_outs AS o
    ON o.organization_id = c.organization_id AND o.email = lower(btrim(c.recipient_email)) WHERE c.recipient_token = _token);
END;
$$;

-- News for the issuer goes to the owner. Used only by other database functions.
CREATE FUNCTION public.queue_issuer_email(_organization_id uuid, _kind text, _dedupe text, _data jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.issuer_emails (organization_id, kind, email, dedupe, data)
  SELECT o.id, _kind, u.email, _dedupe, coalesce(_data, '{}'::jsonb)
  FROM public.organizations AS o JOIN auth.users AS u ON u.id = o.owner_id
  WHERE o.id = _organization_id AND u.email_confirmed_at IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.email_suppressions AS s WHERE s.email = lower(u.email))
  ON CONFLICT (dedupe) DO NOTHING;
$$;

-- Mail providers act against a sender at about 0.3% spam reports, which would stop every customer's email, not only this one's.
CREATE FUNCTION public.check_email_health()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  sent integer;
  bounced integer;
  complained integer;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE e.status = 'bounced'), count(*) FILTER (WHERE e.status = 'complained')
  INTO sent, bounced, complained FROM public.certificate_emails AS e
  WHERE e.organization_id = NEW.organization_id AND e.created_at > now() - interval '30 days'
    AND e.status IN ('sent', 'delayed', 'delivered', 'bounced', 'complained');
  IF (complained >= 3 AND complained > sent * 0.003) OR (bounced >= 20 AND bounced > sent * 0.1) THEN
    INSERT INTO public.email_suspensions (organization_id, reason)
    VALUES (NEW.organization_id, format('In 30 days, %s of %s emails bounced and %s were reported as spam', bounced, sent, complained))
    ON CONFLICT DO NOTHING;
    IF FOUND THEN
      PERFORM public.queue_issuer_email(NEW.organization_id, 'email_suspended', 'suspended:' || NEW.organization_id || ':' || now()::date,
        jsonb_build_object('bounced', bounced, 'complained', complained, 'sent', sent));
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER check_email_health AFTER UPDATE OF status ON public.certificate_emails
FOR EACH ROW WHEN (NEW.status IN ('bounced', 'complained') AND OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.check_email_health();
CREATE FUNCTION public.support_resume_email(_organization_id uuid, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := public.require_support();
BEGIN
  DELETE FROM public.email_suspensions WHERE organization_id = _organization_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Email is not paused for this organisation' USING ERRCODE = 'PT409'; END IF;
  INSERT INTO public.support_actions (actor_id, organization_id, action, reason) VALUES (actor, _organization_id, 'resume_email', _reason);
END;
$$;

-- The same queue rules as for recipients' emails.
CREATE FUNCTION public.claim_issuer_emails()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE work uuid;
BEGIN
  UPDATE public.issuer_emails SET status = 'failed', detail = 'Sending was interrupted', lease_until = NULL
  WHERE status = 'sending' AND lease_until < now() AND first_tried_at < now() - interval '20 hours';
  UPDATE public.issuer_emails SET status = 'failed', detail = 'Waited too long to be sent' WHERE status = 'queued' AND created_at < now() - interval '3 days';
  PERFORM pg_advisory_xact_lock(hashtextextended('claim_issuer_emails', 0));
  SELECT e.group_id INTO work FROM public.issuer_emails AS e WHERE e.status = 'sending' AND e.lease_until < now() ORDER BY e.first_tried_at LIMIT 1;
  IF work IS NOT NULL THEN
    UPDATE public.issuer_emails SET lease_until = now() + interval '3 minutes' WHERE group_id = work AND status = 'sending';
  ELSE
    work := gen_random_uuid();
    UPDATE public.issuer_emails SET status = 'sending', group_id = work, first_tried_at = now(), lease_until = now() + interval '3 minutes'
    WHERE id IN (SELECT q.id FROM public.issuer_emails AS q WHERE q.status = 'queued' ORDER BY q.created_at, q.id LIMIT 100);
    IF NOT FOUND THEN RETURN NULL; END IF;
  END IF;
  RETURN (SELECT jsonb_build_object('group_id', work, 'emails', jsonb_agg(jsonb_build_object(
      'id', e.id, 'email', e.email, 'kind', e.kind, 'data', e.data, 'org_name', o.name) ORDER BY e.id))
    FROM public.issuer_emails AS e JOIN public.organizations AS o ON o.id = e.organization_id
    WHERE e.group_id = work AND e.status = 'sending');
END;
$$;
CREATE FUNCTION public.finish_issuer_emails(_group_id uuid, _results jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.issuer_emails AS e SET status = CASE WHEN r.provider_id IS NULL THEN 'failed' ELSE 'sent' END,
    provider_id = r.provider_id, detail = left(r.detail, 300), lease_until = NULL
  FROM jsonb_to_recordset(_results) AS r(id uuid, provider_id text, detail text)
  WHERE e.id = r.id AND e.group_id = _group_id AND e.status = 'sending';
$$;
CREATE FUNCTION public.release_issuer_emails(_group_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.issuer_emails SET status = 'queued', group_id = NULL, first_tried_at = NULL, lease_until = NULL
  WHERE group_id = _group_id AND status = 'sending';
$$;

CREATE FUNCTION public.get_email_settings(_organization_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT to_jsonb(s) - 'organization_id' - 'updated_at' FROM public.email_settings AS s WHERE s.organization_id = o.id),
    '{"remind_unopened":false,"nudge_share":false,"remind_ending":false,"notify_ending":true,"monthly_report":false,"weekly_report":false,
      "notify_leads":true,"notify_scan_spike":true,"notify_delivery":true}'::jsonb) || jsonb_build_object(
    'sender', (SELECT to_jsonb(e) - 'organization_id' - 'provider_id' FROM public.email_senders AS e WHERE e.organization_id = o.id),
    'suspended', (SELECT e.reason FROM public.email_suspensions AS e WHERE e.organization_id = o.id),
    'plan', public.organization_plan(o.id))
  FROM public.organizations AS o WHERE o.id = _organization_id AND public.is_org_admin(auth.uid(), o.id);
$$;
CREATE FUNCTION public.save_email_settings(_organization_id uuid, _settings jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE chosen public.email_settings;
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.email_settings (organization_id) VALUES (_organization_id) ON CONFLICT DO NOTHING;
  SELECT * INTO chosen FROM public.email_settings WHERE organization_id = _organization_id FOR UPDATE;
  chosen := jsonb_populate_record(chosen, coalesce(_settings, '{}'::jsonb));
  IF (chosen.remind_unopened OR chosen.nudge_share OR chosen.monthly_report OR chosen.remind_ending) AND NOT public.has_growth_plan(_organization_id) THEN
    RAISE EXCEPTION 'Automatic emails come with the Growth plan' USING ERRCODE = 'PT403';
  END IF;
  IF chosen.weekly_report AND public.organization_plan(_organization_id) NOT IN ('institute', 'enterprise') THEN
    RAISE EXCEPTION 'The weekly report comes with the Institute plan' USING ERRCODE = 'PT403';
  END IF;
  UPDATE public.email_settings SET remind_unopened = chosen.remind_unopened, nudge_share = chosen.nudge_share, remind_ending = chosen.remind_ending,
    notify_ending = chosen.notify_ending, monthly_report = chosen.monthly_report, weekly_report = chosen.weekly_report, notify_leads = chosen.notify_leads,
    notify_scan_spike = chosen.notify_scan_spike, notify_delivery = chosen.notify_delivery, updated_at = now()
  WHERE organization_id = _organization_id;
END;
$$;

-- Reminders to recipients. Every rule is here: who, how many, and how far apart. It can run as often as wanted.
CREATE FUNCTION public.queue_recipient_reminders()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE queued integer;
BEGIN
  IF NOT public.feature_on('email_automations') THEN RETURN 0; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('queue_recipient_reminders', 0));
  WITH people AS (
    SELECT c.id, c.organization_id, c.batch_id, btrim(c.recipient_email) AS email, s.remind_unopened, s.nudge_share,
      (SELECT max(e.created_at) FROM public.certificate_emails AS e WHERE e.certificate_id = c.id AND e.status <> 'failed') AS last_email,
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

-- The sender's own domain. The email-sender function talks to the provider and saves the answer here.
CREATE FUNCTION public.require_email_sender(_organization_id uuid, _dedicated boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.require_feature('email_senders');
  IF NOT public.has_growth_plan(_organization_id) THEN RAISE EXCEPTION 'Your own sending address comes with the Growth plan' USING ERRCODE = 'PT403'; END IF;
  IF _dedicated AND public.organization_plan(_organization_id) NOT IN ('institute', 'enterprise') THEN
    RAISE EXCEPTION 'A separate sending subdomain comes with the Institute plan' USING ERRCODE = 'PT403';
  END IF;
END;
$$;
CREATE FUNCTION public.save_email_sender(_organization_id uuid, _domain text, _local_part text, _provider_id text, _status text, _records jsonb, _tested boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.email_senders AS s WHERE s.domain = lower(_domain) AND s.organization_id <> _organization_id) THEN
    RAISE EXCEPTION 'Another organisation already uses this domain. Contact support.' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public.email_senders AS s (organization_id, domain, local_part, provider_id, status, records, checked_at)
  VALUES (_organization_id, lower(_domain), lower(_local_part), _provider_id, _status, coalesce(_records, '[]'::jsonb), now())
  ON CONFLICT (organization_id) DO UPDATE SET domain = excluded.domain, local_part = excluded.local_part, provider_id = excluded.provider_id,
    status = excluded.status, records = excluded.records, checked_at = now(),
    tested_at = CASE WHEN _tested THEN now() WHEN s.domain = excluded.domain THEN s.tested_at END;
END;
$$;
CREATE FUNCTION public.find_email_sender(_organization_id uuid, _domain text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT to_jsonb(s) FROM public.email_senders AS s WHERE s.organization_id = _organization_id OR s.domain = lower(_domain)
  ORDER BY s.organization_id = _organization_id LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.queue_certificate_emails(uuid, uuid, text, text, timestamptz, text), public.email_stopped(uuid, text),
  public.cancel_scheduled_emails(uuid), public.record_email_activity(uuid, text), public.get_batch_email_report(uuid), public.get_email_choice(uuid),
  public.stop_certificate_emails(uuid), public.check_email_health(), public.support_resume_email(uuid, text),
  public.queue_issuer_email(uuid, text, text, jsonb), public.claim_issuer_emails(), public.finish_issuer_emails(uuid, jsonb), public.release_issuer_emails(uuid),
  public.get_email_settings(uuid), public.save_email_settings(uuid, jsonb), public.queue_recipient_reminders(), public.require_email_sender(uuid, boolean),
  public.save_email_sender(uuid, text, text, text, text, jsonb, boolean), public.find_email_sender(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_email_choice(uuid), public.stop_certificate_emails(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_certificate_emails(uuid, uuid, text, text, timestamptz, text), public.cancel_scheduled_emails(uuid),
  public.get_batch_email_report(uuid), public.support_resume_email(uuid, text), public.get_email_settings(uuid),
  public.save_email_settings(uuid, jsonb), public.require_email_sender(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.stop_certificate_emails(uuid), public.record_email_activity(uuid, text), public.claim_issuer_emails(),
  public.finish_issuer_emails(uuid, jsonb), public.release_issuer_emails(uuid),
  public.save_email_sender(uuid, text, text, text, text, jsonb, boolean), public.find_email_sender(uuid, text), public.queue_recipient_reminders() TO service_role;
