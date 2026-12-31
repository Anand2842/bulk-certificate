-- End dates that an issuer set can be moved later, free, on the same QR code. Verification itself never ends.
ALTER TABLE public.certificate_lifecycle_events
  DROP CONSTRAINT certificate_lifecycle_events_action_check,
  ADD CONSTRAINT certificate_lifecycle_events_action_check CHECK (action IN ('revoked', 'expired', 'reissue_requested', 'reissued', 'corrected', 'extended')),
  ADD COLUMN previous_end timestamptz,
  ADD COLUMN new_end timestamptz;
ALTER TABLE public.certificate_batches ADD COLUMN auto_extend_months integer CHECK (auto_extend_months BETWEEN 1 AND 60);
CREATE INDEX certificates_end_idx ON public.certificates(valid_until) WHERE valid_until IS NOT NULL AND status = 'active';

CREATE FUNCTION public.move_end_dates(_ids uuid[], _until timestamptz, _reason text, _actor uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE moved integer;
BEGIN
  WITH before AS (
    SELECT c.id, c.organization_id, c.valid_until, c.serial_number FROM public.certificates AS c
    -- Only later, or never. An earlier date would take away what the recipient was given.
    WHERE c.id = ANY (_ids) AND c.status = 'active' AND c.valid_until IS NOT NULL AND (_until IS NULL OR _until > c.valid_until) FOR UPDATE
  ), changed AS (
    UPDATE public.certificates AS c SET valid_until = _until, updated_at = now() FROM before AS b WHERE c.id = b.id RETURNING c.id
  ), sent AS (
    SELECT public.queue_webhook(b.organization_id, 'certificate.extended', jsonb_build_object('code', b.serial_number, 'valid_until', _until)) FROM before AS b JOIN changed USING (id)
  )
  INSERT INTO public.certificate_lifecycle_events (organization_id, certificate_id, action, previous_status, reason, actor_id, previous_end, new_end)
  SELECT b.organization_id, b.id, 'extended', 'active', _reason, _actor, b.valid_until, _until FROM before AS b CROSS JOIN (SELECT count(*) FROM sent) AS s;
  GET DIAGNOSTICS moved = ROW_COUNT;
  RETURN moved;
END;
$$;
-- One certificate, a chosen list or a whole batch. No credit is used.
CREATE FUNCTION public.extend_certificates(_organization_id uuid, _until timestamptz, _reason text, _certificate_ids uuid[] DEFAULT NULL, _batch_id uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE note text := btrim(_reason, E' \t\n\r');
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  IF (_certificate_ids IS NULL) = (_batch_id IS NULL) OR cardinality(_certificate_ids) > 10000 THEN RAISE EXCEPTION 'Choose a batch or up to 10,000 certificates' USING ERRCODE = 'PT400'; END IF;
  IF note IS NULL OR char_length(note) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Enter a reason of 1 to 500 characters' USING ERRCODE = 'PT400'; END IF;
  IF _until <= now() THEN RAISE EXCEPTION 'Choose an end date in the future' USING ERRCODE = 'PT400'; END IF;
  RETURN public.move_end_dates(ARRAY(SELECT c.id FROM public.certificates AS c WHERE c.organization_id = _organization_id AND (c.id = ANY (_certificate_ids) OR c.batch_id = _batch_id)), _until, note, auth.uid());
END;
$$;
CREATE FUNCTION public.set_auto_extend(_batch_id uuid, _months integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.certificate_batches AS b SET auto_extend_months = _months WHERE b.id = _batch_id AND public.is_org_admin(auth.uid(), b.organization_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Batch unavailable' USING ERRCODE = '42501'; END IF;
END;
$$;
CREATE FUNCTION public.list_ending_certificates(_organization_id uuid, _days integer DEFAULT 30)
RETURNS TABLE(id uuid, recipient_name text, serial_number text, valid_until timestamptz, batch_id uuid, batch_name text, auto_extend_months integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.id, c.recipient_name, c.serial_number, c.valid_until, b.id, b.name, b.auto_extend_months
  FROM public.certificates AS c LEFT JOIN public.certificate_batches AS b ON b.id = c.batch_id
  WHERE c.organization_id = _organization_id AND public.is_org_admin(auth.uid(), _organization_id) AND c.status = 'active' AND c.valid_until < now() + make_interval(days => least(greatest(_days, 1), 365))
  ORDER BY c.valid_until, c.recipient_name, c.id LIMIT 500;
$$;

-- Which reminders a certificate has had, for this end date. Extending it starts them again.
CREATE TABLE public.ending_notices (
  certificate_id uuid NOT NULL REFERENCES public.certificates(id) ON DELETE CASCADE,
  valid_until timestamptz NOT NULL,
  days integer NOT NULL CHECK (days IN (30, 7, 1, 0)),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (certificate_id, valid_until, days)
);
ALTER TABLE public.ending_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ending_notices FROM PUBLIC, anon, authenticated, service_role;

-- Runs as often as wanted. A day it did not run is caught up without repeating anything.
CREATE FUNCTION public.run_end_dates()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  noted integer;
  batch record;
BEGIN
  IF NOT public.feature_on('end_date_reminders') THEN RETURN 0; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('run_end_dates', 0));

  FOR batch IN SELECT b.id, b.auto_extend_months AS months, c.valid_until, array_agg(c.id) AS ids FROM public.certificate_batches AS b JOIN public.certificates AS c ON c.batch_id = b.id
    WHERE b.auto_extend_months IS NOT NULL AND c.status = 'active' AND c.valid_until < now() + interval '1 day' AND c.valid_until > now() - interval '1 day' GROUP BY b.id, c.valid_until
  LOOP
    PERFORM public.move_end_dates(batch.ids, batch.valid_until + make_interval(months => batch.months), 'Extended by the rule for this batch', NULL);
  END LOOP;

  -- Only the nearest step: a certificate that is first seen 5 days before its end gets the 7-day reminder, not the 30-day one as well.
  CREATE TEMP TABLE new_notices ON COMMIT DROP AS
  SELECT c.id, c.organization_id, c.valid_until, c.serial_number, c.batch_id, c.recipient_email, step.days, public.organization_plan(c.organization_id) AS plan
  FROM public.certificates AS c JOIN public.organizations AS o ON o.id = c.organization_id
  CROSS JOIN LATERAL (SELECT CASE WHEN c.valid_until <= now() THEN 0 WHEN c.valid_until <= now() + interval '1 day' THEN 1 WHEN c.valid_until <= now() + interval '7 days' THEN 7 ELSE 30 END AS days) AS step
  WHERE c.status = 'active' AND c.valid_until > now() - interval '7 days' AND c.valid_until <= now() + interval '30 days'
    AND NOT EXISTS (SELECT 1 FROM public.certificate_batches AS b WHERE b.id = c.batch_id AND b.auto_extend_months IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM public.ending_notices AS n WHERE n.certificate_id = c.id AND n.valid_until = c.valid_until AND n.days = step.days);
  INSERT INTO public.ending_notices (certificate_id, valid_until, days) SELECT id, valid_until, days FROM new_notices ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS noted = ROW_COUNT;

  -- One email for each organisation and step, whatever the number of certificates. Starter gets the 30-day one only.
  PERFORM public.queue_issuer_email(n.organization_id, 'ending', 'ending:' || n.organization_id || ':' || n.days || ':' || (now() AT TIME ZONE 'Asia/Kolkata')::date, jsonb_build_object('count', count(*), 'days', n.days))
  FROM new_notices AS n WHERE n.days > 0 AND (n.plan IN ('growth', 'institute', 'enterprise') OR (n.plan = 'starter' AND n.days = 30))
    AND coalesce((SELECT s.notify_ending FROM public.email_settings AS s WHERE s.organization_id = n.organization_id), true)
  GROUP BY n.organization_id, n.days;
  -- Recipients hear only if the issuer chose it, and at most twice.
  INSERT INTO public.certificate_emails (certificate_id, organization_id, batch_id, email, kind, days_left)
  SELECT n.id, n.organization_id, n.batch_id, btrim(n.recipient_email), 'ending', n.days FROM new_notices AS n JOIN public.email_settings AS s ON s.organization_id = n.organization_id
  WHERE s.remind_ending AND n.days IN (30, 7) AND n.plan IN ('growth', 'institute', 'enterprise') AND public.valid_email_address(btrim(n.recipient_email)) AND NOT public.email_stopped(n.organization_id, n.recipient_email)
    AND NOT EXISTS (SELECT 1 FROM public.email_suspensions AS x WHERE x.organization_id = n.organization_id);
  PERFORM public.queue_webhook(n.organization_id, CASE WHEN n.days = 0 THEN 'certificate.expired' ELSE 'certificate.expiring' END, jsonb_build_object('code', n.serial_number, 'valid_until', n.valid_until, 'days', n.days)) FROM new_notices AS n;
  DROP TABLE new_notices;
  RETURN noted;
END;
$$;

-- The page of a certificate past its end date can ask the issuer to renew it.
CREATE FUNCTION public.can_request_renewal(_certificate_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.feature_on('end_date_reminders') AND EXISTS (SELECT 1 FROM public.certificates AS c WHERE c.id = _certificate_id AND c.status = 'active' AND c.valid_until <= now());
$$;
CREATE FUNCTION public.request_renewal(_certificate_id uuid, _name text, _phone text, _consent text, _website text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.can_request_renewal(_certificate_id) THEN RAISE EXCEPTION 'This certificate does not need to be renewed' USING ERRCODE = 'PT409'; END IF;
  PERFORM public.add_scan_lead((SELECT c.organization_id FROM public.certificates AS c WHERE c.id = _certificate_id), NULL, _certificate_id, 'a', 'renewing a certificate', _name, _phone, _consent, _website);
END;
$$;

-- As before, plus the two end dates in the history.
CREATE OR REPLACE FUNCTION public.get_certificate_lifecycle(_certificate_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'status', c.status, 'valid_until', c.valid_until,
    'events', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', e.id, 'action', e.action, 'reason', e.reason, 'actor_id', e.actor_id,
        'previous_status', e.previous_status, 'occurred_at', e.occurred_at,
        'previous_name', e.previous_name, 'new_name', e.new_name,
        'previous_end', e.previous_end, 'new_end', e.new_end,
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

REVOKE ALL ON FUNCTION public.move_end_dates(uuid[], timestamptz, text, uuid), public.extend_certificates(uuid, timestamptz, text, uuid[], uuid), public.set_auto_extend(uuid, integer),
  public.list_ending_certificates(uuid, integer), public.run_end_dates(), public.can_request_renewal(uuid), public.request_renewal(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_request_renewal(uuid), public.request_renewal(uuid, text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.extend_certificates(uuid, timestamptz, text, uuid[], uuid), public.set_auto_extend(uuid, integer), public.list_ending_certificates(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.run_end_dates() TO service_role;
