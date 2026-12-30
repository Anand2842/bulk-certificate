-- Undoes 20261230110000 and 20261230111000, newest first. Put the matching older website back first.
-- Certificates issued meanwhile keep their showQertiva setting, which the older website ignores.
-- Accounts closed meanwhile stay closed: their details were removed for good.
-- Plans set by support are deleted, so note the rows of account_plans first if they are needed.
DROP TRIGGER refuse_free_whatsapp ON public.certificate_whatsapp;
DROP TRIGGER limit_free_emails ON public.certificate_emails;
DROP TRIGGER mark_certificate_design ON public.certificate_batch_designs;
DROP FUNCTION public.refuse_free_whatsapp(), public.limit_free_emails(), public.mark_certificate_design(),
  public.get_monthly_report(uuid, date), public.support_set_plan(uuid, text, text, uuid);
ALTER TABLE public.product_settings DROP COLUMN free_yearly_emails;
ALTER POLICY "Members can view verification logs" ON public.certificate_verifications USING (EXISTS (
  SELECT 1 FROM public.certificates AS c WHERE c.id = certificate_verifications.certificate_id AND public.is_org_member(auth.uid(), c.organization_id)
));
DROP FUNCTION public.get_certificate_verification_page(text);
CREATE OR REPLACE FUNCTION public.get_certificate_verification_page(_token text)
 RETURNS TABLE(id uuid, serial_number text, recipient_name text, recipient_data jsonb, status text, issued_at timestamp with time zone, organization_id uuid, valid_until timestamp with time zone, org_name text, org_logo_url text, verification_fields text[], brand_primary_color text, brand_accent_color text, verification_description text, verification_cta_label text, verification_cta_url text)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.check_code_lookup(_token);
  RETURN QUERY SELECT c.id, c.serial_number, c.recipient_name, c.recipient_data,
    c.status, c.issued_at, c.organization_id, c.valid_until,
    b.org_name, b.org_logo_url, b.verification_fields,
    o.brand_primary_color, o.brand_accent_color, o.verification_description,
    CASE WHEN c.status = 'active' THEN o.verification_cta_label END,
    CASE WHEN c.status = 'active' THEN o.verification_cta_url END
  FROM public.verify_certificate_by_token(_token) AS c
  CROSS JOIN LATERAL public.get_org_branding_for_certificate(c.id) AS b
  JOIN public.organizations AS o ON o.id = c.organization_id;
  IF NOT FOUND THEN PERFORM public.note_code_miss(); END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.find_print_certificate(_token text)
 RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('id', i.id, 'serial_number', i.serial_number,
    'recipient_name', CASE WHEN o.minimal THEN '' ELSE i.recipient_name END,
    'status', CASE WHEN i.status = 'active' AND i.valid_until <= now() THEN 'ended' ELSE i.status END,
    'issued_at', i.issued_at, 'valid_until', i.valid_until, 'organization_id', i.organization_id,
    'recipient_data', jsonb_build_object('certificate_title', o.title, 'event', o.event_name,
      'event_date', o.event_date::text) || CASE WHEN o.vendor_line THEN jsonb_build_object('printed_by', o.vendor_name) ELSE '{}'::jsonb END,
    'branding', jsonb_build_object('org_name', o.organizer, 'org_logo_url', w.logo_url))
  FROM public.print_issuances AS i
  JOIN public.print_orders AS o ON o.id = i.order_id
  JOIN public.organizations AS w ON w.id = i.organization_id
  WHERE i.verification_token = _token OR i.serial_number = _token
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.get_recipient_certificate(_token uuid)
 RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'serial_number', c.serial_number, 'verification_token', c.verification_token,
    'recipient_name', c.recipient_name, 'recipient_data', c.recipient_data,
    'status', CASE WHEN c.status = 'active' AND c.valid_until <= now() THEN 'ended' ELSE c.status END,
    'issued_at', c.issued_at, 'valid_until', c.valid_until,
    'org_name', b.org_name, 'org_logo_url', b.org_logo_url,
    'title', coalesce(nullif(btrim(d.render_config->>'templateName'), ''), t.name),
    'config', CASE WHEN c.status = 'active' THEN d.render_config END
  )
  FROM public.certificates AS c
  JOIN public.templates AS t ON t.id = c.template_id
  CROSS JOIN LATERAL public.get_org_branding_for_certificate(c.id) AS b
  LEFT JOIN public.certificate_batch_designs AS d ON d.batch_id = c.batch_id AND d.template_id = c.template_id
  WHERE c.recipient_token = _token AND c.status <> 'draft';
$$;

CREATE OR REPLACE FUNCTION public.claim_certificate_emails()
 RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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

CREATE OR REPLACE FUNCTION public.get_certificate_usage(_organization_id uuid DEFAULT NULL::uuid, _issuer text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  account uuid := auth.uid();
  issuer text := nullif(btrim(_issuer), '');
  usage record;
  paid integer;
BEGIN
  IF account IS NULL OR (_organization_id IS NOT NULL AND NOT public.is_org_member(account, _organization_id)) THEN
    RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501';
  END IF;
  IF _organization_id IS NOT NULL THEN
    SELECT o.owner_id, coalesce(issuer, o.name) INTO account, issuer FROM public.organizations AS o WHERE o.id = _organization_id;
  END IF;
  SELECT s.* INTO usage FROM public.free_allowance_state(account, issuer) AS s;
  IF usage.state = 'review' THEN
    INSERT INTO public.free_allowances (allowance_key) VALUES (usage.allowance_key) ON CONFLICT DO NOTHING;
    INSERT INTO public.free_allowance_accounts (account_id, allowance_key) VALUES (account, usage.allowance_key) ON CONFLICT DO NOTHING;
    UPDATE public.free_allowances AS f SET status = 'review', review_reason = usage.review_reason,
      issuer_key = coalesce(f.issuer_key, public.issuer_name_key(issuer))
    WHERE f.allowance_key = usage.allowance_key AND f.status = 'open';
  END IF;
  SELECT coalesce((SELECT a.balance FROM public.certificate_credit_accounts AS a WHERE a.account_id = account), 0) INTO paid;
  RETURN jsonb_build_object('state', usage.state, 'free_limit', usage.yearly_limit, 'free_used', usage.used,
    'free_left', usage.remaining, 'resets_at', usage.resets_at, 'paid_left', paid, 'available', paid + usage.remaining);
END;
$$;

CREATE OR REPLACE FUNCTION public.support_organization(_organization_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.require_support();
  RETURN (SELECT jsonb_build_object(
    'id', o.id, 'name', o.name, 'created_at', o.created_at,
    'owner', jsonb_build_object('email', u.email, 'confirmed', u.email_confirmed_at IS NOT NULL, 'last_sign_in_at', u.last_sign_in_at),
    'usage', (SELECT to_jsonb(s) FROM public.free_allowance_state(o.owner_id, o.name) AS s),
    'paid_left', coalesce((SELECT a.balance FROM public.certificate_credit_accounts AS a WHERE a.account_id = o.owner_id), 0),
    'orders', public.credit_orders_json(o.owner_id, false),
    'batches', coalesce((SELECT jsonb_agg(to_jsonb(b)) FROM (
      SELECT b.id, b.name, b.total_count, b.status, b.created_at,
        (SELECT count(*) FROM public.certificate_emails AS e WHERE e.batch_id = b.id AND e.status = 'delivered') AS emails_delivered,
        (SELECT count(*) FROM public.certificate_emails AS e WHERE e.batch_id = b.id AND e.status IN ('bounced', 'suppressed', 'failed', 'complained')) AS emails_failed
      FROM public.certificate_batches AS b WHERE b.organization_id = o.id ORDER BY b.created_at DESC LIMIT 20) AS b), '[]'::jsonb),
    'print_orders', coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM (
      SELECT p.id, p.event_name, p.status, jsonb_array_length(p.roster) AS quantity, p.created_at
      FROM public.print_orders AS p WHERE p.organization_id = o.id ORDER BY p.created_at DESC LIMIT 20) AS p), '[]'::jsonb),
    'entries', coalesce((SELECT jsonb_agg(to_jsonb(e)) FROM (
      SELECT e.id, e.reason, e.free_change, e.paid_change, e.created_at FROM public.certificate_credit_entries AS e
      WHERE e.account_id = o.owner_id ORDER BY e.id DESC LIMIT 30) AS e), '[]'::jsonb),
    'actions', coalesce((SELECT jsonb_agg(to_jsonb(s)) FROM (
      SELECT s.id, s.action, s.detail, s.reason, s.created_at, staff.email AS actor FROM public.support_actions AS s
      LEFT JOIN auth.users AS staff ON staff.id = s.actor_id
      WHERE s.organization_id = o.id ORDER BY s.created_at DESC LIMIT 30) AS s), '[]'::jsonb))
  FROM public.organizations AS o LEFT JOIN auth.users AS u ON u.id = o.owner_id WHERE o.id = _organization_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_engagement(_kind text, _id uuid)
 RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH subject AS (
    SELECT b.total_count AS issued, b.organization_id FROM public.certificate_batches AS b WHERE _kind = 'batch' AND b.id = _id
    UNION ALL
    SELECT (SELECT count(*)::integer FROM public.print_issuances AS i WHERE i.order_id = o.id AND i.status = 'active'), o.organization_id
    FROM public.print_orders AS o WHERE _kind = 'print_order' AND o.id = _id
  ), events AS (
    SELECT v.event_type, c.id FROM public.certificates AS c
    JOIN public.certificate_verifications AS v ON v.certificate_id = c.id WHERE _kind = 'batch' AND c.batch_id = _id
    UNION ALL
    SELECT v.event_type, i.id FROM public.print_issuances AS i
    JOIN public.certificate_verifications AS v ON v.print_issuance_id = i.id WHERE _kind = 'print_order' AND i.order_id = _id
  )
  SELECT jsonb_build_object('issued', s.issued,
    'scans', (SELECT count(*) FROM events WHERE event_type = 'verification'),
    'certificates_scanned', (SELECT count(DISTINCT id) FROM events WHERE event_type = 'verification'),
    'views', (SELECT count(*) FROM events WHERE event_type = 'certificate_view'),
    'downloads', (SELECT count(*) FROM events WHERE event_type = 'certificate_download'),
    'shares', (SELECT count(*) FROM events WHERE event_type IN ('linkedin', 'share')))
  FROM subject AS s WHERE public.is_org_member(auth.uid(), s.organization_id);
$$;

CREATE OR REPLACE FUNCTION public.get_verification_funnel(_organization_id uuid, _days integer)
 RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  as_of timestamptz := now();
  last_day date := (as_of AT TIME ZONE 'UTC')::date;
  first_day date;
  window_start timestamptz;
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN
    RAISE EXCEPTION 'Verification analytics require an organization admin' USING ERRCODE = '42501';
  END IF;
  IF _days IS NULL OR _days NOT IN (7, 30, 90) THEN
    RAISE EXCEPTION 'Choose a 7, 30, or 90 day range' USING ERRCODE = 'PT400';
  END IF;
  first_day := last_day - (_days - 1);
  window_start := first_day::timestamp AT TIME ZONE 'UTC';

  RETURN (
    WITH events AS MATERIALIZED (
      SELECT c.id AS certificate_id, c.batch_id, v.event_type,
        (v.verified_at AT TIME ZONE 'UTC')::date AS day
      FROM public.certificates AS c
      JOIN public.certificate_verifications AS v ON v.certificate_id = c.id
      WHERE c.organization_id = _organization_id
        AND v.verified_at >= window_start AND v.verified_at <= as_of
    ), totals AS (
      SELECT
        count(*) FILTER (WHERE event_type = 'verification') AS scans,
        count(*) FILTER (WHERE event_type = 'issuer_cta_click') AS cta_clicks,
        count(DISTINCT certificate_id) FILTER (WHERE event_type = 'verification') AS distinct_certificates_scanned
      FROM events
    ), daily AS (
      SELECT day, count(*) FILTER (WHERE event_type = 'verification') AS scans,
        count(*) FILTER (WHERE event_type = 'issuer_cta_click') AS cta_clicks
      FROM events GROUP BY day
    ), by_certificate AS (
      SELECT certificate_id AS id, count(*) FILTER (WHERE event_type = 'verification') AS scans,
        count(*) FILTER (WHERE event_type = 'issuer_cta_click') AS cta_clicks
      FROM events GROUP BY certificate_id
      ORDER BY scans DESC, cta_clicks DESC, id LIMIT 5
    ), by_batch AS (
      SELECT b.id, count(*) FILTER (WHERE e.event_type = 'verification') AS scans,
        count(*) FILTER (WHERE e.event_type = 'issuer_cta_click') AS cta_clicks
      FROM events AS e
      JOIN public.certificate_batches AS b ON b.id = e.batch_id AND b.organization_id = _organization_id
      GROUP BY b.id
      ORDER BY scans DESC, cta_clicks DESC, b.id LIMIT 5
    )
    SELECT jsonb_build_object(
      'start_day', first_day,
      'end_day', last_day,
      'scans', t.scans,
      'cta_clicks', t.cta_clicks,
      'clicks_per_scan', t.cta_clicks::numeric / nullif(t.scans, 0),
      'distinct_certificates_scanned', t.distinct_certificates_scanned,
      'daily', (
        SELECT jsonb_agg(jsonb_build_object(
          'day', first_day + dates.offset_days,
          'scans', coalesce(d.scans, 0), 'cta_clicks', coalesce(d.cta_clicks, 0)
        ) ORDER BY dates.offset_days)
        FROM generate_series(0, _days - 1) AS dates(offset_days)
        LEFT JOIN daily AS d ON d.day = first_day + dates.offset_days
      ),
      'top_certificates', coalesce((
        SELECT jsonb_agg(to_jsonb(c) ORDER BY c.scans DESC, c.cta_clicks DESC, c.id)
        FROM by_certificate AS c
      ), '[]'::jsonb),
      'top_batches', coalesce((
        SELECT jsonb_agg(to_jsonb(b) ORDER BY b.scans DESC, b.cta_clicks DESC, b.id)
        FROM by_batch AS b
      ), '[]'::jsonb)
    )
    FROM totals AS t
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_certificate_verification_page(text) FROM PUBLIC, service_role;
GRANT EXECUTE ON FUNCTION public.get_certificate_verification_page(text) TO anon, authenticated;
DROP FUNCTION public.require_growth_plan(uuid), public.has_growth_plan(uuid), public.organization_plan(uuid);
DROP TABLE public.account_plans;

DROP FUNCTION public.support_close_account(uuid, text, uuid);
DROP TRIGGER keep_issued_batches ON public.certificate_batches;
DROP TRIGGER keep_print_certificates ON public.print_issuances;
DROP TRIGGER keep_issued_certificates ON public.certificates;
DROP FUNCTION public.keep_issued_batches(), public.keep_issued_certificates();
