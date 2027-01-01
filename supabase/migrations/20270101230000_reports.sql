-- Reports that add up to the events (goals E2 to E5). Every number below is a count of rows that analytics_events lists, and nothing is stored twice.

-- 1. The path from certificate to admission.
-- Printed certificates now count too, so the totals are the whole organisation. A message that arrived stays arrived, even if it is reported as spam later.
DROP FUNCTION public.get_certificate_journey(uuid, uuid, text, uuid, date, date);
DROP FUNCTION public.certificate_journey(uuid, uuid, text, uuid, date, date);
DROP FUNCTION public.get_top_sharers(uuid, date, date);
DROP FUNCTION public.compare_certificates(uuid, text, date, date);
DROP FUNCTION public.certificate_steps(uuid, uuid, text, uuid, date, date);

-- What became of each certificate. Every step counts certificates, so a step can be divided by the one before it.
-- Used only by other database functions, which check who is asking.
CREATE FUNCTION public.certificate_steps(_organization_id uuid, _batch_id uuid, _course text, _template_id uuid, _from date, _to date, _branch text DEFAULT NULL)
RETURNS TABLE(id uuid, recipient_name text, code text, batch_id uuid, template_id uuid, course text, branch text, issued_at timestamptz,
  delivered boolean, opened boolean, downloaded boolean, shared boolean, checked boolean, shown boolean, pressed boolean, shares bigint, checks bigint, leads bigint, admitted bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH chosen AS MATERIALIZED (
    SELECT c.* FROM public.certificates AS c
    WHERE c.organization_id = _organization_id AND c.status <> 'draft' AND (_batch_id IS NULL OR c.batch_id = _batch_id) AND (_template_id IS NULL OR c.template_id = _template_id)
      AND (_course IS NULL OR public.certificate_course(c.recipient_data) = _course) AND (_branch IS NULL OR public.certificate_branch(c.recipient_data) = _branch)
      AND (_from IS NULL OR c.issued_at >= _from::timestamp AT TIME ZONE 'Asia/Kolkata') AND (_to IS NULL OR c.issued_at < (_to + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
  )
  SELECT c.id, c.recipient_name, c.serial_number, c.batch_id, c.template_id, public.certificate_course(c.recipient_data), public.certificate_branch(c.recipient_data), c.issued_at,
    EXISTS (SELECT 1 FROM public.certificate_message_events AS m WHERE m.certificate_id = c.id AND m.event = 'delivered'
      AND NOT EXISTS (SELECT 1 FROM public.certificate_message_events AS b WHERE b.message_id = m.message_id AND b.event = 'bounced')),
    coalesce(v.opened, false), coalesce(v.downloaded, false), v.shares > 0, v.checks > 0, coalesce(o.shown, false), coalesce(o.pressed, false), v.shares, v.checks, l.leads, l.admitted
  FROM chosen AS c
  -- One indexed look-up for each certificate. Joining grouped events instead compared every certificate with every event.
  CROSS JOIN LATERAL (SELECT bool_or(v.event_type = 'certificate_view') AS opened, bool_or(v.event_type = 'certificate_download') AS downloaded,
      count(*) FILTER (WHERE v.event_type IN ('share', 'linkedin')) AS shares, count(*) FILTER (WHERE v.event_type = 'verification') AS checks
    FROM public.certificate_verifications AS v WHERE v.certificate_id = c.id) AS v
  CROSS JOIN LATERAL (SELECT bool_or(e.event = 'shown') AS shown, bool_or(e.event = 'pressed') AS pressed FROM public.scan_offer_events AS e WHERE e.certificate_id = c.id AND e.offer_id IS NOT NULL) AS o
  CROSS JOIN LATERAL (SELECT count(*) AS leads, count(*) FILTER (WHERE l.status = 'admitted') AS admitted FROM public.scan_leads AS l WHERE l.certificate_id = c.id) AS l
  UNION ALL
  -- Print Desk. The order is its batch. It has no course, branch, template or recipient's page, and no offer is shown on it.
  SELECT i.id, i.recipient_name, i.serial_number, i.order_id, NULL, NULL, NULL, i.issued_at, false, false, false, v.shares > 0, v.checks > 0, false, false, v.shares, v.checks, 0, 0
  FROM public.print_issuances AS i
  CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE v.event_type IN ('share', 'linkedin')) AS shares, count(*) FILTER (WHERE v.event_type = 'verification') AS checks
    FROM public.certificate_verifications AS v WHERE v.print_issuance_id = i.id) AS v
  WHERE i.organization_id = _organization_id AND (_batch_id IS NULL OR i.order_id = _batch_id) AND _template_id IS NULL AND _course IS NULL AND _branch IS NULL
    AND (_from IS NULL OR i.issued_at >= _from::timestamp AT TIME ZONE 'Asia/Kolkata') AND (_to IS NULL OR i.issued_at < (_to + 1)::timestamp AT TIME ZONE 'Asia/Kolkata');
$$;

CREATE FUNCTION public.certificate_journey(_organization_id uuid, _batch_id uuid, _course text, _template_id uuid, _from date, _to date, _branch text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH steps AS MATERIALIZED (SELECT * FROM public.certificate_steps(_organization_id, _batch_id, _course, _template_id, _from, _to, _branch)
  ), events AS MATERIALIZED (
    SELECT steps.id AS certificate_id, v.event_type, v.platform, v.typed, v.visitor, v.device, v.city, v.region, v.verified_at AT TIME ZONE 'Asia/Kolkata' AS local_time FROM public.certificate_verifications AS v JOIN steps ON steps.id = v.certificate_id
    UNION ALL
    SELECT steps.id, v.event_type, v.platform, v.typed, v.visitor, v.device, v.city, v.region, v.verified_at AT TIME ZONE 'Asia/Kolkata' FROM public.certificate_verifications AS v JOIN steps ON steps.id = v.print_issuance_id
  ), checks AS (SELECT * FROM events WHERE event_type = 'verification'
  ), places AS (
    -- A place with fewer than three checks could point to one person.
    SELECT CASE WHEN count(*) >= 3 THEN p.city END AS city, CASE WHEN count(*) >= 3 THEN p.region END AS region, count(*) AS checks FROM checks AS p WHERE p.city IS NOT NULL OR p.region IS NOT NULL GROUP BY p.city, p.region
  ), months AS (
    SELECT m.month, sum(m.checks) AS checks, sum(m.shares) AS shares, sum(m.leads) AS leads FROM (
      SELECT date_trunc('month', e.local_time)::date AS month, count(*) FILTER (WHERE e.event_type = 'verification') AS checks, count(*) FILTER (WHERE e.event_type IN ('share', 'linkedin')) AS shares, 0 AS leads FROM events AS e GROUP BY 1
      UNION ALL SELECT date_trunc('month', l.created_at AT TIME ZONE 'Asia/Kolkata')::date, 0, 0, count(*) FROM public.scan_leads AS l JOIN steps ON steps.id = l.certificate_id GROUP BY 1) AS m
    GROUP BY m.month ORDER BY m.month DESC LIMIT 12
  )
  SELECT jsonb_build_object(
    'issued', count(*), 'delivered', count(*) FILTER (WHERE s.delivered), 'opened', count(*) FILTER (WHERE s.opened), 'downloaded', count(*) FILTER (WHERE s.downloaded),
    'shared', count(*) FILTER (WHERE s.shared), 'checked', count(*) FILTER (WHERE s.checked), 'shown', count(*) FILTER (WHERE s.shown), 'pressed', count(*) FILTER (WHERE s.pressed),
    'leads', coalesce(sum(s.leads), 0), 'admitted', coalesce(sum(s.admitted), 0), 'shares', coalesce(sum(s.shares), 0), 'scans', coalesce(sum(s.checks), 0),
    'platforms', coalesce((SELECT jsonb_object_agg(p.platform, p.shares) FROM (SELECT coalesce(e.platform, CASE WHEN e.event_type = 'linkedin' THEN 'linkedin_profile' ELSE 'other' END) AS platform, count(*) AS shares FROM events AS e WHERE e.event_type IN ('share', 'linkedin') GROUP BY 1) AS p), '{}'::jsonb),
    'scan_kinds', (SELECT jsonb_build_object('typed', count(*) FILTER (WHERE typed), 'qr_or_link', count(*) FILTER (WHERE NOT typed), 'not_known', count(*) FILTER (WHERE typed IS NULL),
      'visitors', (SELECT count(*) FROM (SELECT FROM checks WHERE visitor IS NOT NULL GROUP BY certificate_id, visitor) AS v), 'visitors_not_known', count(*) FILTER (WHERE visitor IS NULL)) FROM checks),
    'devices', coalesce((SELECT jsonb_object_agg(d.device, d.checks) FROM (SELECT coalesce(device, 'not_known') AS device, count(*) AS checks FROM checks GROUP BY 1) AS d), '{}'::jsonb),
    'hours', coalesce((SELECT jsonb_object_agg(h.hour, h.checks) FROM (SELECT extract(hour FROM local_time)::integer AS hour, count(*) AS checks FROM checks GROUP BY 1) AS h), '{}'::jsonb),
    'places', coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM (SELECT city, region, sum(checks) AS checks FROM places GROUP BY city, region ORDER BY (city IS NULL AND region IS NULL), sum(checks) DESC, city LIMIT 20) AS p), '[]'::jsonb),
    'months', coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.month) FROM months AS m), '[]'::jsonb),
    'emails', (SELECT jsonb_build_object('sent', count(*), 'delivered', count(*) FILTER (WHERE m.arrived), 'opened', count(*) FILTER (WHERE e.opened_at IS NOT NULL), 'not_delivered', count(*) FILTER (WHERE e.status IN ('bounced', 'suppressed', 'failed')))
      FROM public.certificate_emails AS e JOIN steps ON steps.id = e.certificate_id
      CROSS JOIN LATERAL (SELECT bool_or(m.event = 'delivered') AND NOT bool_or(m.event = 'bounced') AS arrived FROM public.certificate_message_events AS m WHERE m.message_id = e.id) AS m WHERE e.kind = 'certificate'),
    'introductions', (SELECT jsonb_build_object('shown', count(*) FILTER (WHERE e.event = 'shown'), 'pressed', count(*) FILTER (WHERE e.event = 'pressed'),
      -- The link carries the certificate's internal id, and a sign-up keeps the link it first came from. Only the total is given.
      'joined', (SELECT count(*) FROM auth.users AS u JOIN steps AS from_here ON from_here.id::text = u.raw_user_meta_data->>'utm_campaign' WHERE u.raw_user_meta_data->>'utm_source' = 'certificate' AND u.email_confirmed_at IS NOT NULL))
      FROM public.scan_offer_events AS e JOIN steps ON steps.id = e.certificate_id WHERE e.offer_id IS NULL))
  FROM steps AS s;
$$;

-- Free and Starter get three totals: issued, scans and shares. The limit is here, not only on the screen. Branches come with Institute.
CREATE FUNCTION public.get_certificate_journey(_organization_id uuid, _batch_id uuid DEFAULT NULL, _course text DEFAULT NULL, _template_id uuid DEFAULT NULL, _from date DEFAULT NULL, _to date DEFAULT NULL, _branch text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE branches boolean := public.organization_plan(_organization_id) IN ('institute', 'enterprise');
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  IF _to < _from THEN RAISE EXCEPTION 'The last day is before the first day' USING ERRCODE = 'PT400'; END IF;
  IF NOT public.has_growth_plan(_organization_id) THEN
    RETURN (SELECT jsonb_build_object('full', false, 'issued', count(*), 'scans', coalesce(sum(s.checks), 0), 'shares', coalesce(sum(s.shares), 0))
      FROM public.certificate_steps(_organization_id, _batch_id, _course, _template_id, _from, _to) AS s);
  END IF;
  IF _branch IS NOT NULL AND NOT branches THEN RAISE EXCEPTION 'Branches come with the Institute plan' USING ERRCODE = 'PT403'; END IF;
  RETURN public.certificate_journey(_organization_id, _batch_id, _course, _template_id, _from, _to, _branch) || (
    SELECT jsonb_build_object('full', true, 'courses', coalesce(jsonb_agg(DISTINCT d.course) FILTER (WHERE d.course IS NOT NULL), '[]'::jsonb),
      'branches', coalesce(jsonb_agg(DISTINCT d.branch) FILTER (WHERE d.branch IS NOT NULL AND branches), '[]'::jsonb))
    FROM (SELECT public.certificate_course(c.recipient_data) AS course, public.certificate_branch(c.recipient_data) AS branch
      FROM public.certificates AS c WHERE c.organization_id = _organization_id AND c.status <> 'draft') AS d);
END;
$$;

-- The same totals for the first page, without working out every step. Any member may see them.
CREATE FUNCTION public.get_certificate_counts(_organization_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('issued', (SELECT count(*) FROM public.certificates AS c WHERE c.organization_id = o.id AND c.status <> 'draft') + (SELECT count(*) FROM public.print_issuances AS i WHERE i.organization_id = o.id),
    'scans', e.scans, 'shares', e.shares, 'link_clicks', CASE WHEN public.has_growth_plan(o.id) THEN e.link_clicks END)
  FROM public.organizations AS o CROSS JOIN LATERAL (
    SELECT count(*) FILTER (WHERE v.event_type = 'verification') AS scans, count(*) FILTER (WHERE v.event_type IN ('share', 'linkedin')) AS shares, count(*) FILTER (WHERE v.event_type = 'issuer_cta_click') AS link_clicks
    FROM (SELECT v.event_type FROM public.certificates AS c JOIN public.certificate_verifications AS v ON v.certificate_id = c.id WHERE c.organization_id = o.id
      UNION ALL SELECT v.event_type FROM public.print_issuances AS i JOIN public.certificate_verifications AS v ON v.print_issuance_id = i.id WHERE i.organization_id = o.id) AS v) AS e
  WHERE o.id = _organization_id AND public.is_org_member(auth.uid(), o.id);
$$;

-- One batch: the same three totals for Free and Starter.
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
    'shares', (SELECT count(*) FROM events WHERE event_type IN ('linkedin', 'share'))) || CASE WHEN public.has_growth_plan(s.organization_id) THEN jsonb_build_object(
    'certificates_scanned', (SELECT count(DISTINCT id) FROM events WHERE event_type = 'verification'),
    'views', (SELECT count(*) FROM events WHERE event_type = 'certificate_view'),
    'downloads', (SELECT count(*) FROM events WHERE event_type = 'certificate_download')) ELSE '{}'::jsonb END
  FROM subject AS s WHERE public.is_org_member(auth.uid(), s.organization_id);
$$;

-- People whose certificates brought the most enquiries and checks after they shared them, among the certificates chosen.
CREATE FUNCTION public.get_top_sharers(_organization_id uuid, _from date DEFAULT NULL, _to date DEFAULT NULL, _batch_id uuid DEFAULT NULL, _course text DEFAULT NULL, _template_id uuid DEFAULT NULL, _branch text DEFAULT NULL)
RETURNS TABLE(id uuid, recipient_name text, code text, course text, shares bigint, checks bigint, leads bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.require_growth_plan(_organization_id);
  IF _branch IS NOT NULL AND public.organization_plan(_organization_id) NOT IN ('institute', 'enterprise') THEN RAISE EXCEPTION 'Branches come with the Institute plan' USING ERRCODE = 'PT403'; END IF;
  RETURN QUERY SELECT s.id, s.recipient_name, s.code, s.course, s.shares, s.checks, s.leads FROM public.certificate_steps(_organization_id, _batch_id, _course, _template_id, _from, _to, _branch) AS s
  WHERE s.shares > 0 AND s.checks > 0 ORDER BY s.leads DESC, s.checks DESC, s.shares DESC, s.code LIMIT 10;
END;
$$;

-- The same certificates as the report above it, split one way. Every column adds up to the report: past 50 rows, the rest are one row.
CREATE FUNCTION public.compare_certificates(_organization_id uuid, _by text, _from date DEFAULT NULL, _to date DEFAULT NULL, _batch_id uuid DEFAULT NULL, _course text DEFAULT NULL, _template_id uuid DEFAULT NULL, _branch text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.require_feature('comparisons'); PERFORM public.require_growth_plan(_organization_id);
  IF _by IS NULL OR _by NOT IN ('batch', 'course', 'template', 'month', 'branch') THEN RAISE EXCEPTION 'Choose what to compare' USING ERRCODE = 'PT400'; END IF;
  IF (_by = 'branch' OR _branch IS NOT NULL) AND public.organization_plan(_organization_id) NOT IN ('institute', 'enterprise') THEN RAISE EXCEPTION 'Comparing branches comes with the Institute plan' USING ERRCODE = 'PT403'; END IF;
  RETURN (
    WITH groups AS (
      SELECT coalesce(max(CASE _by WHEN 'batch' THEN coalesce(b.name, p.event_name) WHEN 'template' THEN t.name ELSE k.key END), 'Not given') AS name, count(*) AS issued,
        count(*) FILTER (WHERE s.delivered) AS delivered, count(*) FILTER (WHERE s.opened) AS opened, count(*) FILTER (WHERE s.downloaded) AS downloaded, count(*) FILTER (WHERE s.shared) AS shared, count(*) FILTER (WHERE s.checked) AS checked,
        sum(s.checks) AS scans, count(*) FILTER (WHERE s.pressed) AS pressed, sum(s.leads) AS leads, sum(s.admitted) AS admitted,
        row_number() OVER (ORDER BY CASE WHEN _by = 'month' THEN k.key END DESC, count(*) DESC, k.key) AS place
      FROM public.certificate_steps(_organization_id, _batch_id, _course, _template_id, _from, _to, _branch) AS s
      CROSS JOIN LATERAL (SELECT CASE _by WHEN 'batch' THEN s.batch_id::text WHEN 'course' THEN s.course WHEN 'template' THEN s.template_id::text WHEN 'branch' THEN s.branch ELSE to_char(s.issued_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') END AS key) AS k
      LEFT JOIN public.certificate_batches AS b ON b.id = s.batch_id LEFT JOIN public.print_orders AS p ON p.id = s.batch_id LEFT JOIN public.templates AS t ON t.id = s.template_id
      GROUP BY k.key
    ), lines AS (
      SELECT least(g.place, 51) AS place, CASE WHEN min(g.place) <= 50 THEN min(g.name) ELSE 'All others (' || count(*) || ')' END AS name, sum(g.issued) AS issued, sum(g.delivered) AS delivered, sum(g.opened) AS opened,
        sum(g.downloaded) AS downloaded, sum(g.shared) AS shared, sum(g.checked) AS checked, sum(g.scans) AS scans, sum(g.pressed) AS pressed, sum(g.leads) AS leads, sum(g.admitted) AS admitted
      FROM groups AS g GROUP BY least(g.place, 51)
    )
    SELECT coalesce(jsonb_agg(to_jsonb(l) - 'place' ORDER BY l.place), '[]'::jsonb) FROM lines AS l);
END;
$$;

-- As before, with printed certificates in the totals. The two lists stay with certificates that have a page to open.
CREATE OR REPLACE FUNCTION public.get_verification_funnel(_organization_id uuid, _days integer)
 RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  as_of timestamptz := now();
  last_day date := (as_of AT TIME ZONE 'Asia/Kolkata')::date;
  first_day date;
  window_start timestamptz;
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN
    RAISE EXCEPTION 'Verification analytics require an organization admin' USING ERRCODE = '42501';
  END IF;
  PERFORM public.require_growth_plan(_organization_id);
  IF _days IS NULL OR _days NOT IN (7, 30, 90) THEN
    RAISE EXCEPTION 'Choose a 7, 30, or 90 day range' USING ERRCODE = 'PT400';
  END IF;
  first_day := last_day - (_days - 1);
  window_start := first_day::timestamp AT TIME ZONE 'Asia/Kolkata';

  RETURN (
    WITH events AS MATERIALIZED (
      SELECT c.id AS certificate_id, c.batch_id, v.event_type,
        (v.verified_at AT TIME ZONE 'Asia/Kolkata')::date AS day, false AS printed
      FROM public.certificates AS c
      JOIN public.certificate_verifications AS v ON v.certificate_id = c.id
      WHERE c.organization_id = _organization_id
        AND v.verified_at >= window_start AND v.verified_at <= as_of
      UNION ALL
      SELECT i.id, NULL, v.event_type, (v.verified_at AT TIME ZONE 'Asia/Kolkata')::date, true
      FROM public.print_issuances AS i
      JOIN public.certificate_verifications AS v ON v.print_issuance_id = i.id
      WHERE i.organization_id = _organization_id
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
      FROM events WHERE NOT printed GROUP BY certificate_id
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

-- As before. An email that arrived and was then reported as spam did arrive.
CREATE OR REPLACE FUNCTION public.get_monthly_report(_organization_id uuid, _month date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  first_day date := date_trunc('month', _month)::date;
  starts timestamptz := first_day::timestamp AT TIME ZONE 'Asia/Kolkata';
  ends timestamptz := (first_day + interval '1 month') AT TIME ZONE 'Asia/Kolkata';
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN
    RAISE EXCEPTION 'Verification analytics require an organization admin' USING ERRCODE = '42501';
  END IF;
  PERFORM public.require_growth_plan(_organization_id);
  IF first_day IS NULL THEN RAISE EXCEPTION 'Choose a month' USING ERRCODE = 'PT400'; END IF;

  RETURN (
    WITH facts AS (
      SELECT c.batch_id AS id, 'issued' AS kind, c.id AS certificate FROM public.certificates AS c
      WHERE c.organization_id = _organization_id AND c.status <> 'draft' AND c.issued_at >= starts AND c.issued_at < ends
      UNION ALL
      SELECT i.order_id, 'issued', i.id FROM public.print_issuances AS i
      WHERE i.organization_id = _organization_id AND i.issued_at >= starts AND i.issued_at < ends
      UNION ALL
      SELECT c.batch_id, v.event_type, c.id FROM public.certificates AS c JOIN public.certificate_verifications AS v ON v.certificate_id = c.id
      WHERE c.organization_id = _organization_id AND v.verified_at >= starts AND v.verified_at < ends
      UNION ALL
      SELECT i.order_id, v.event_type, i.id FROM public.print_issuances AS i JOIN public.certificate_verifications AS v ON v.print_issuance_id = i.id
      WHERE i.organization_id = _organization_id AND v.verified_at >= starts AND v.verified_at < ends
      UNION ALL
      SELECT e.batch_id, CASE WHEN m.arrived THEN 'email_delivered'
        WHEN e.status IN ('bounced', 'suppressed', 'failed') THEN 'email_problem' ELSE 'email_waiting' END, e.certificate_id
      FROM public.certificate_emails AS e
      CROSS JOIN LATERAL (SELECT bool_or(m.event = 'delivered') AND NOT bool_or(m.event = 'bounced') AS arrived FROM public.certificate_message_events AS m WHERE m.message_id = e.id) AS m
      WHERE e.organization_id = _organization_id AND e.kind = 'certificate' AND e.created_at >= starts AND e.created_at < ends
    ), batches AS (
      SELECT f.id, coalesce(b.name, p.event_name, 'Single certificates') AS name,
        count(*) FILTER (WHERE f.kind = 'issued') AS issued,
        count(*) FILTER (WHERE f.kind = 'email_delivered') AS emails_delivered,
        count(*) FILTER (WHERE f.kind = 'email_problem') AS emails_not_delivered,
        count(*) FILTER (WHERE f.kind = 'verification') AS scans,
        count(DISTINCT f.certificate) FILTER (WHERE f.kind = 'verification') AS certificates_scanned,
        count(*) FILTER (WHERE f.kind = 'certificate_view') AS opened,
        count(*) FILTER (WHERE f.kind = 'certificate_download') AS downloads,
        count(*) FILTER (WHERE f.kind IN ('linkedin', 'share')) AS shares,
        count(*) FILTER (WHERE f.kind = 'issuer_cta_click') AS link_clicks
      FROM facts AS f
      LEFT JOIN public.certificate_batches AS b ON b.id = f.id
      LEFT JOIN public.print_orders AS p ON p.id = f.id
      GROUP BY f.id, b.name, p.event_name
    )
    SELECT jsonb_build_object('month', first_day, 'batches',
      coalesce(jsonb_agg(to_jsonb(b) - 'id' ORDER BY b.issued DESC, b.scans DESC, b.name, b.id), '[]'::jsonb)) FROM batches AS b
  );
END;
$$;

-- 2. The monthly email. Three numbers, how the month's certificates are doing, and one thing to do.
DROP FUNCTION public.report_facts(uuid, timestamptz, timestamptz);
CREATE FUNCTION public.report_facts(_organization_id uuid, _from date, _to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  starts timestamptz := _from::timestamp AT TIME ZONE 'Asia/Kolkata';
  ends timestamptz := (_to + 1)::timestamp AT TIME ZONE 'Asia/Kolkata';
  happened record; enquiries record; mail record; path record; offers boolean;
BEGIN
  SELECT count(*) FILTER (WHERE v.event_type = 'verification') AS scans, count(*) FILTER (WHERE v.event_type IN ('share', 'linkedin')) AS shares INTO happened FROM (
    SELECT v.event_type FROM public.certificate_verifications AS v JOIN public.certificates AS c ON c.id = v.certificate_id WHERE c.organization_id = _organization_id AND v.verified_at >= starts AND v.verified_at < ends
    UNION ALL SELECT v.event_type FROM public.certificate_verifications AS v JOIN public.print_issuances AS i ON i.id = v.print_issuance_id WHERE i.organization_id = _organization_id AND v.verified_at >= starts AND v.verified_at < ends) AS v;
  SELECT count(*) AS ever, count(*) FILTER (WHERE l.created_at >= starts AND l.created_at < ends) AS leads, count(*) FILTER (WHERE l.status = 'new' AND l.anonymised_at IS NULL) AS waiting,
    -- Marked as admitted in these days, whenever the enquiry came, and still marked.
    count(*) FILTER (WHERE l.status = 'admitted' AND EXISTS (SELECT 1 FROM public.scan_lead_changes AS h WHERE h.lead_id = l.id AND h.status = 'admitted' AND h.created_at >= starts AND h.created_at < ends)) AS admitted
  INTO enquiries FROM public.scan_leads AS l WHERE l.organization_id = _organization_id;
  SELECT count(*) AS tried, count(*) FILTER (WHERE e.status IN ('bounced', 'suppressed', 'failed')) AS failed INTO mail FROM public.certificate_emails AS e
  WHERE e.organization_id = _organization_id AND e.kind = 'certificate' AND e.created_at >= starts AND e.created_at < ends;
  -- The certificates issued in these days, and what has become of them by now.
  SELECT count(*) AS issued, count(*) FILTER (WHERE s.delivered) AS delivered, count(*) FILTER (WHERE s.opened) AS opened, count(*) FILTER (WHERE s.shared) AS shared, count(*) FILTER (WHERE s.checked) AS checked
  INTO path FROM public.certificate_steps(_organization_id, NULL, NULL, NULL, _from, _to) AS s;
  offers := enquiries.ever > 0 OR (public.feature_on('scan_offers') AND EXISTS (SELECT 1 FROM public.scan_offers AS o WHERE o.organization_id = _organization_id AND o.status = 'live'));
  RETURN to_jsonb(path) || jsonb_build_object('scans', happened.scans, 'shares', happened.shares, 'leads', enquiries.leads, 'admitted', enquiries.admitted, 'offers', offers, 'action', CASE
    WHEN enquiries.waiting = 1 THEN 'Do this next: contact the person who asked and has not been contacted yet.'
    WHEN enquiries.waiting > 1 THEN format('Do this next: contact the %s people who asked and have not been contacted yet.', enquiries.waiting)
    WHEN mail.failed > 0 AND mail.failed * 20 >= mail.tried THEN format('Do this next: %s emails did not arrive. Correct the addresses and send them again.', mail.failed)
    WHEN path.issued >= 20 AND happened.shares * 20 < path.issued THEN 'Do this next: few people shared their certificate. Turn on the reminder that asks them to.'
    WHEN happened.scans >= 20 AND public.feature_on('scan_offers') AND NOT EXISTS (SELECT 1 FROM public.scan_offers AS o WHERE o.organization_id = _organization_id AND o.status = 'live') THEN format('Do this next: people checked your certificates %s times and saw no offer from you. Add one.', happened.scans)
    WHEN path.issued = 0 THEN 'Do this next: issue the certificates for your latest batch.'
    ELSE 'Do this next: email the next batch as soon as you issue it, so everyone gets their own link.' END);
END;
$$;

-- Growth includes the monthly report, so the owner gets it unless they turn it off.
ALTER TABLE public.email_settings ALTER COLUMN monthly_report SET DEFAULT true;
UPDATE public.email_settings SET monthly_report = true;
CREATE OR REPLACE FUNCTION public.get_email_settings(_organization_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT to_jsonb(s) - 'organization_id' - 'updated_at' FROM public.email_settings AS s WHERE s.organization_id = o.id),
    '{"remind_unopened":false,"nudge_share":false,"remind_ending":false,"notify_ending":true,"monthly_report":true,"weekly_report":false,
      "notify_leads":true,"notify_scan_spike":true,"notify_delivery":true}'::jsonb) || jsonb_build_object(
    'sender', (SELECT to_jsonb(e) - 'organization_id' - 'provider_id' FROM public.email_senders AS e WHERE e.organization_id = o.id),
    'suspended', (SELECT e.reason FROM public.email_suspensions AS e WHERE e.organization_id = o.id),
    'plan', public.organization_plan(o.id))
  FROM public.organizations AS o WHERE o.id = _organization_id AND public.is_org_admin(auth.uid(), o.id);
$$;
-- Sent in the first days of a month or week, so turning it on late does not send an old one.
CREATE OR REPLACE FUNCTION public.queue_reports()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  item record;
  facts jsonb;
  queued integer := 0;
BEGIN
  IF NOT public.feature_on('email_automations') THEN RETURN 0; END IF;
  FOR item IN
    SELECT o.id AS organization_id, p.starts, p.ends, p.label, p.key FROM public.organizations AS o LEFT JOIN public.email_settings AS s ON s.organization_id = o.id
    CROSS JOIN LATERAL (
      SELECT (date_trunc('month', today) - interval '1 month')::date AS starts, date_trunc('month', today)::date AS ends, to_char(date_trunc('month', today) - interval '1 month', 'FMMonth YYYY') AS label, 'month' AS key
      WHERE coalesce(s.monthly_report, true) AND extract(day FROM today) <= 7 AND public.has_growth_plan(o.id)
      UNION ALL
      SELECT (date_trunc('week', today) - interval '7 days')::date, date_trunc('week', today)::date, 'the week of ' || to_char(date_trunc('week', today) - interval '7 days', 'FMDD FMMonth'), 'week'
      WHERE s.weekly_report AND extract(isodow FROM today) <= 3 AND public.organization_plan(o.id) IN ('institute', 'enterprise')) AS p
    WHERE NOT EXISTS (SELECT 1 FROM public.issuer_emails AS e WHERE e.dedupe = 'report:' || o.id || ':' || p.key || ':' || p.starts)
  LOOP
    facts := public.report_facts(item.organization_id, item.starts, item.ends - 1);
    IF (facts->>'issued')::integer + (facts->>'scans')::integer + (facts->>'shares')::integer + (facts->>'leads')::integer + (facts->>'admitted')::integer = 0 THEN CONTINUE; END IF; -- nothing to say
    PERFORM public.queue_issuer_email(item.organization_id, 'monthly_report', 'report:' || item.organization_id || ':' || item.key || ':' || item.starts, facts || jsonb_build_object('month', item.label));
    queued := queued + 1;
  END LOOP;
  RETURN queued;
END;
$$;

-- The button in the email carries the email's id, so an opened report is known even when the email service does not track opens.
CREATE FUNCTION public.open_report_email(_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.issuer_emails AS e SET opened_at = now() WHERE e.id = _id AND e.kind = 'monthly_report' AND e.opened_at IS NULL AND public.is_org_admin(auth.uid(), e.organization_id);
$$;
-- Whether the monthly reports are read. Totals only.
CREATE FUNCTION public.support_report_emails(_days integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.require_support();
  RETURN (SELECT jsonb_build_object('sent', count(*), 'opened', count(*) FILTER (WHERE e.opened_at IS NOT NULL)) FROM public.issuer_emails AS e JOIN public.organizations AS o ON o.id = e.organization_id
    WHERE NOT o.is_test AND e.kind = 'monthly_report' AND e.status NOT IN ('queued', 'sending', 'failed') AND e.created_at >= now() - make_interval(days => _days));
END;
$$;

-- 3. Each month's certificates, compared fairly: what happened within 30 days of the day each was issued.
-- A month with fewer than 20 certificates, or whose 30 days are not over, has no result. The numbers are held back here, not only on the screen.
-- Printed certificates are left out, because nobody can open or share one online.
CREATE FUNCTION public.get_cohorts(_organization_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE first_month date := (date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') - interval '11 months')::date;
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.require_feature('comparisons'); PERFORM public.require_growth_plan(_organization_id);
  RETURN (
    WITH cohorts AS (
      SELECT date_trunc('month', c.issued_at AT TIME ZONE 'Asia/Kolkata')::date AS month, count(*) AS issued,
        count(*) FILTER (WHERE v.opened) AS opened, count(*) FILTER (WHERE v.shared) AS shared, count(*) FILTER (WHERE v.checked) AS checked, sum(l.leads) AS leads
      FROM public.certificates AS c
      CROSS JOIN LATERAL (SELECT bool_or(v.event_type = 'certificate_view') AS opened, bool_or(v.event_type IN ('share', 'linkedin')) AS shared, bool_or(v.event_type = 'verification') AS checked
        FROM public.certificate_verifications AS v WHERE v.certificate_id = c.id AND v.verified_at < c.issued_at + interval '30 days') AS v
      CROSS JOIN LATERAL (SELECT count(*) AS leads FROM public.scan_leads AS l WHERE l.certificate_id = c.id AND l.created_at < c.issued_at + interval '30 days') AS l
      WHERE c.organization_id = _organization_id AND c.status <> 'draft' AND c.issued_at >= first_month::timestamp AT TIME ZONE 'Asia/Kolkata' GROUP BY 1
    )
    SELECT coalesce(jsonb_agg(CASE
      WHEN k.issued < 20 THEN jsonb_build_object('month', k.month, 'issued', k.issued, 'state', 'small')
      WHEN now() < (k.month + interval '1 month') AT TIME ZONE 'Asia/Kolkata' + interval '30 days' THEN jsonb_build_object('month', k.month, 'issued', k.issued, 'state', 'early')
      ELSE to_jsonb(k) || jsonb_build_object('state', 'ready') END ORDER BY k.month DESC), '[]'::jsonb) FROM cohorts AS k);
END;
$$;

-- As before, and both sides are now counted the same way. Only real organisations, and only when enough of them are about this size.
CREATE OR REPLACE FUNCTION public.get_benchmark(_organization_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  needed integer := (SELECT p.benchmark_min_organizations FROM public.product_settings AS p);
  mine integer;
  result jsonb;
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.require_feature('comparisons'); PERFORM public.require_growth_plan(_organization_id);
  SELECT count(*) INTO mine FROM public.certificates AS c WHERE c.organization_id = _organization_id AND c.status <> 'draft' AND c.issued_at > now() - interval '1 year';
  IF needed IS NULL OR mine < 100 THEN RETURN NULL; END IF;
  WITH issued AS (
    SELECT c.organization_id, c.id, EXISTS (SELECT 1 FROM public.certificate_verifications AS v WHERE v.certificate_id = c.id AND v.event_type IN ('share', 'linkedin')) AS shared,
      EXISTS (SELECT 1 FROM public.certificate_verifications AS v WHERE v.certificate_id = c.id AND v.event_type = 'verification') AS checked
    FROM public.certificates AS c JOIN public.organizations AS o ON o.id = c.organization_id
    WHERE (o.id = _organization_id OR NOT o.is_test) AND c.status <> 'draft' AND c.issued_at > now() - interval '1 year'
  ), rates AS (
    SELECT i.organization_id, avg(i.shared::integer) AS shared, avg(i.checked::integer) AS checked FROM issued AS i GROUP BY i.organization_id
    HAVING count(*) >= 100 AND (CASE WHEN count(*) >= 2000 THEN 3 WHEN count(*) >= 500 THEN 2 ELSE 1 END) = (CASE WHEN mine >= 2000 THEN 3 WHEN mine >= 500 THEN 2 ELSE 1 END)
  ), others AS (SELECT * FROM rates AS r WHERE r.organization_id <> _organization_id)
  SELECT CASE WHEN count(*) >= needed THEN jsonb_build_object('organizations', count(*),
    'shared', round(percentile_cont(0.5) WITHIN GROUP (ORDER BY o.shared)::numeric, 3), 'checked', round(percentile_cont(0.5) WITHIN GROUP (ORDER BY o.checked)::numeric, 3),
    'mine', (SELECT jsonb_build_object('shared', round(r.shared, 3), 'checked', round(r.checked, 3)) FROM rates AS r WHERE r.organization_id = _organization_id)) END INTO result FROM others AS o;
  RETURN result;
END;
$$;

-- 4. Alerts. Checks that suddenly rise, checks that stop after a steady month, and emails that do not arrive.
ALTER TABLE public.issuer_emails DROP CONSTRAINT issuer_emails_kind_check, ADD CONSTRAINT issuer_emails_kind_check CHECK (kind IN
  ('lead', 'ending', 'monthly_report', 'scan_spike', 'scan_drop', 'delivery_problem', 'correction_request', 'offer_removed', 'email_suspended', 'sender_stopped', 'batch_copy'));
-- At most one alert about a rise each week, one about a fall each month, and one about delivery for each batch.
CREATE OR REPLACE FUNCTION public.run_alerts()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE item record; sent integer := 0;
BEGIN
  IF NOT public.feature_on('alerts') THEN RETURN 0; END IF;
  FOR item IN
    WITH scans AS (
      SELECT c.organization_id AS org, v.verified_at AS at FROM public.certificate_verifications AS v JOIN public.certificates AS c ON c.id = v.certificate_id WHERE v.event_type = 'verification' AND v.verified_at > now() - interval '35 days'
      UNION ALL SELECT i.organization_id, v.verified_at FROM public.certificate_verifications AS v JOIN public.print_issuances AS i ON i.id = v.print_issuance_id WHERE v.event_type = 'verification' AND v.verified_at > now() - interval '35 days'
    ), organisations AS MATERIALIZED ( -- otherwise the plan and settings below are looked up again for every check
      SELECT s.org, count(*) FILTER (WHERE s.at > now() - interval '1 day') AS today, count(*) FILTER (WHERE s.at <= now() - interval '1 day' AND s.at > now() - interval '29 days') / 28.0 AS usual,
        count(*) FILTER (WHERE s.at > now() - interval '7 days') AS week,
        -- The quietest of the four weeks before. A burst after one batch always fades, so a fall means something only after four busy weeks.
        least(count(*) FILTER (WHERE s.at <= now() - interval '7 days' AND s.at > now() - interval '14 days'), count(*) FILTER (WHERE s.at <= now() - interval '14 days' AND s.at > now() - interval '21 days'),
          count(*) FILTER (WHERE s.at <= now() - interval '21 days' AND s.at > now() - interval '28 days'), count(*) FILTER (WHERE s.at <= now() - interval '28 days')) AS quietest
      FROM scans AS s GROUP BY s.org
    )
    SELECT o.org, k.kind, o.today, round(o.usual) AS usual, o.week, o.quietest FROM organisations AS o
    CROSS JOIN LATERAL (SELECT 'scan_spike' AS kind, interval '7 days' AS again WHERE o.today >= greatest(50, 5 * o.usual) UNION ALL SELECT 'scan_drop', interval '28 days' WHERE o.quietest >= 50 AND o.week * 5 <= o.quietest) AS k
    WHERE public.has_growth_plan(o.org) AND coalesce((SELECT s.notify_scan_spike FROM public.email_settings AS s WHERE s.organization_id = o.org), true)
      AND NOT EXISTS (SELECT 1 FROM public.issuer_emails AS e WHERE e.organization_id = o.org AND e.kind = k.kind AND e.created_at > now() - k.again)
      -- The first busy day of a new organisation is not unusual: there is nothing to compare it with yet.
      AND (EXISTS (SELECT 1 FROM public.certificates AS c JOIN public.certificate_verifications AS v ON v.certificate_id = c.id WHERE c.organization_id = o.org AND v.event_type = 'verification' AND v.verified_at <= now() - interval '7 days')
        OR EXISTS (SELECT 1 FROM public.print_issuances AS i JOIN public.certificate_verifications AS v ON v.print_issuance_id = i.id WHERE i.organization_id = o.org AND v.event_type = 'verification' AND v.verified_at <= now() - interval '7 days'))
  LOOP
    PERFORM public.queue_issuer_email(item.org, item.kind, CASE item.kind WHEN 'scan_spike' THEN 'spike:' ELSE 'drop:' END || item.org || ':' || (now() AT TIME ZONE 'Asia/Kolkata')::date,
      CASE item.kind WHEN 'scan_spike' THEN jsonb_build_object('today', item.today, 'usual', item.usual) ELSE jsonb_build_object('week', item.week, 'usual', item.quietest) END);
    sent := sent + 1;
  END LOOP;
  FOR item IN
    SELECT e.organization_id AS org, e.batch_id, max(b.name) AS name, count(*) AS tried, count(*) FILTER (WHERE e.status IN ('bounced', 'suppressed', 'failed')) AS failed
    FROM public.certificate_emails AS e JOIN public.certificate_batches AS b ON b.id = e.batch_id WHERE e.kind = 'certificate' AND e.created_at > now() - interval '3 days'
    GROUP BY e.organization_id, e.batch_id HAVING count(*) FILTER (WHERE e.status IN ('bounced', 'suppressed', 'failed')) >= greatest(3, count(*) * 0.1)
  LOOP
    IF coalesce((SELECT s.notify_delivery FROM public.email_settings AS s WHERE s.organization_id = item.org), true) AND NOT EXISTS (SELECT 1 FROM public.issuer_emails AS e WHERE e.dedupe = 'delivery:' || item.batch_id) THEN
      PERFORM public.queue_issuer_email(item.org, 'delivery_problem', 'delivery:' || item.batch_id, jsonb_build_object('sent', item.tried, 'failed', item.failed, 'batch', item.name));
      sent := sent + 1;
    END IF;
  END LOOP;
  RETURN sent;
END;
$$;

REVOKE ALL ON FUNCTION public.certificate_steps(uuid, uuid, text, uuid, date, date, text), public.certificate_journey(uuid, uuid, text, uuid, date, date, text), public.get_certificate_journey(uuid, uuid, text, uuid, date, date, text),
  public.get_certificate_counts(uuid), public.get_top_sharers(uuid, date, date, uuid, text, uuid, text), public.compare_certificates(uuid, text, date, date, uuid, text, uuid, text), public.report_facts(uuid, date, date),
  public.open_report_email(uuid), public.support_report_emails(integer), public.get_cohorts(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_certificate_journey(uuid, uuid, text, uuid, date, date, text), public.get_certificate_counts(uuid), public.get_top_sharers(uuid, date, date, uuid, text, uuid, text),
  public.compare_certificates(uuid, text, date, date, uuid, text, uuid, text), public.open_report_email(uuid), public.support_report_emails(integer), public.get_cohorts(uuid) TO authenticated;
