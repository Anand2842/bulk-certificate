-- Undoes 20261230100000 to 20261230103000, newest first. Put the matching older website back first.
-- Corrected names and chosen end dates stay on the certificates. Recipients' messages and the
-- history of corrections are deleted, so export certificate_reports and the 'corrected' rows of
-- certificate_lifecycle_events first if they are needed.
DROP FUNCTION public.report_wrong_details(uuid, text), public.list_certificate_reports(uuid), public.resolve_certificate_report(uuid);
DROP TABLE public.certificate_reports;

DROP FUNCTION public.verify_print_certificate(text);
ALTER FUNCTION public.find_print_certificate(text) RENAME TO verify_print_certificate;
GRANT EXECUTE ON FUNCTION public.verify_print_certificate(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.verify_print_certificate(text), public.verify_certificate_by_token(text) TO anon, authenticated;
CREATE OR REPLACE FUNCTION public.get_certificate_verification_page(_token text)
 RETURNS TABLE(id uuid, serial_number text, recipient_name text, recipient_data jsonb, status text, issued_at timestamp with time zone, organization_id uuid, valid_until timestamp with time zone, org_name text, org_logo_url text, verification_fields text[], brand_primary_color text, brand_accent_color text, verification_description text, verification_cta_label text, verification_cta_url text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT c.id, c.serial_number, c.recipient_name, c.recipient_data,
    c.status, c.issued_at, c.organization_id, c.valid_until,
    b.org_name, b.org_logo_url, b.verification_fields,
    o.brand_primary_color, o.brand_accent_color, o.verification_description,
    CASE WHEN c.status = 'active' THEN o.verification_cta_label END,
    CASE WHEN c.status = 'active' THEN o.verification_cta_url END
  FROM public.verify_certificate_by_token(_token) AS c
  CROSS JOIN LATERAL public.get_org_branding_for_certificate(c.id) AS b
  JOIN public.organizations AS o ON o.id = c.organization_id;
$function$
;
DROP FUNCTION public.check_code_lookup(text), public.note_code_miss(), public.request_network();
DROP TABLE public.code_lookup_misses;

DROP TRIGGER keep_end_date_on_reissue ON public.certificate_lifecycle_events;
DROP FUNCTION public.keep_end_date_on_reissue(), public.issue_certificates(uuid, text, jsonb, jsonb, uuid, timestamptz);
CREATE OR REPLACE FUNCTION public.issue_certificates(_organization_id uuid, _name text, _rows jsonb, _designs jsonb, _request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;
REVOKE ALL ON FUNCTION public.issue_certificates(uuid, text, jsonb, jsonb, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.issue_certificates(uuid, text, jsonb, jsonb, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.claim_certificate_emails()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;
CREATE OR REPLACE FUNCTION public.support_manage_certificate(_certificate_id uuid, _action text, _reason text, _request_id uuid, _recipient_name text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  actor uuid := public.require_support();
  organization uuid;
BEGIN
  SELECT organization_id INTO STRICT organization FROM public.certificates WHERE id = _certificate_id;
  PERFORM set_config('qertiva.support_organization', organization::text, true);
  PERFORM public.manage_certificate_lifecycle(_certificate_id, _action, _reason, _request_id, NULL, _recipient_name);
  PERFORM set_config('qertiva.support_organization', '', true);
  INSERT INTO public.support_actions (id, actor_id, organization_id, action, detail, reason)
  VALUES (_request_id, actor, organization, 'certificate_' || _action, jsonb_build_object('certificate_id', _certificate_id), _reason)
  ON CONFLICT (id) DO NOTHING;
  RETURN _request_id;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.get_certificate_lifecycle(_certificate_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;
DROP FUNCTION public.correct_certificate_name(uuid, text, text, uuid);
GRANT INSERT, UPDATE ON public.certificates TO authenticated;
DELETE FROM public.certificate_lifecycle_events WHERE action = 'corrected';
ALTER TABLE public.certificate_lifecycle_events
  DROP CONSTRAINT lifecycle_correction_details,
  DROP CONSTRAINT certificate_lifecycle_events_action_check,
  ADD CONSTRAINT certificate_lifecycle_events_action_check CHECK (action IN ('revoked', 'expired', 'reissue_requested', 'reissued')),
  DROP COLUMN previous_name,
  DROP COLUMN new_name;
