-- One set of numbers for the dashboard, the CSV, the API and the emails. Counts and categories only; nobody who scans is identified.
CREATE INDEX scan_leads_certificate_idx ON public.scan_leads(certificate_id);

CREATE FUNCTION public.certificate_branch(_data jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT nullif(btrim(d.value), '') FROM jsonb_each_text(CASE WHEN jsonb_typeof(_data) = 'object' THEN _data ELSE '{}'::jsonb END) AS d
  WHERE lower(regexp_replace(d.key, '[^a-zA-Z]', '', 'g')) IN ('branch', 'branchname', 'centre', 'centrename', 'center', 'centername', 'campus')
  ORDER BY d.key LIMIT 1;
$$;

-- What became of each certificate. Every step counts certificates, so a step can be divided by the one before it.
-- Used only by other database functions, which check who is asking.
CREATE FUNCTION public.certificate_steps(_organization_id uuid, _batch_id uuid, _course text, _template_id uuid, _from date, _to date)
RETURNS TABLE(id uuid, recipient_name text, code text, batch_id uuid, template_id uuid, course text, branch text, issued_at timestamptz,
  delivered boolean, opened boolean, downloaded boolean, shared boolean, checked boolean, shown boolean, pressed boolean, shares bigint, checks bigint, leads bigint, admitted bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH chosen AS MATERIALIZED (
    SELECT c.* FROM public.certificates AS c
    WHERE c.organization_id = _organization_id AND c.status <> 'draft' AND (_batch_id IS NULL OR c.batch_id = _batch_id) AND (_template_id IS NULL OR c.template_id = _template_id)
      AND (_course IS NULL OR public.certificate_course(c.recipient_data) = _course)
      AND (_from IS NULL OR c.issued_at >= _from::timestamp AT TIME ZONE 'Asia/Kolkata') AND (_to IS NULL OR c.issued_at < (_to + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
  ), events AS (
    SELECT v.certificate_id, bool_or(v.event_type = 'certificate_view') AS opened, bool_or(v.event_type = 'certificate_download') AS downloaded,
      count(*) FILTER (WHERE v.event_type IN ('share', 'linkedin')) AS shares, count(*) FILTER (WHERE v.event_type = 'verification') AS checks
    FROM public.certificate_verifications AS v JOIN chosen ON chosen.id = v.certificate_id GROUP BY v.certificate_id
  ), sent AS (
    SELECT s.certificate_id FROM (
      SELECT e.certificate_id FROM public.certificate_emails AS e JOIN chosen ON chosen.id = e.certificate_id WHERE e.status = 'delivered' OR e.opened_at IS NOT NULL
      UNION SELECT m.certificate_id FROM public.certificate_whatsapp AS m JOIN chosen ON chosen.id = m.certificate_id WHERE m.status IN ('delivered', 'read')) AS s
  ), offers AS (
    SELECT e.certificate_id, bool_or(e.event = 'shown') AS shown, bool_or(e.event = 'pressed') AS pressed
    FROM public.scan_offer_events AS e JOIN chosen ON chosen.id = e.certificate_id WHERE e.offer_id IS NOT NULL GROUP BY e.certificate_id
  ), enquiries AS (
    SELECT l.certificate_id, count(*) AS leads, count(*) FILTER (WHERE l.status = 'admitted') AS admitted FROM public.scan_leads AS l JOIN chosen ON chosen.id = l.certificate_id GROUP BY l.certificate_id
  )
  SELECT c.id, c.recipient_name, c.serial_number, c.batch_id, c.template_id, public.certificate_course(c.recipient_data), public.certificate_branch(c.recipient_data), c.issued_at,
    s.certificate_id IS NOT NULL, coalesce(v.opened, false), coalesce(v.downloaded, false), coalesce(v.shares, 0) > 0, coalesce(v.checks, 0) > 0, coalesce(o.shown, false), coalesce(o.pressed, false),
    coalesce(v.shares, 0), coalesce(v.checks, 0), coalesce(l.leads, 0), coalesce(l.admitted, 0)
  FROM chosen AS c LEFT JOIN events AS v ON v.certificate_id = c.id LEFT JOIN sent AS s ON s.certificate_id = c.id LEFT JOIN offers AS o ON o.certificate_id = c.id LEFT JOIN enquiries AS l ON l.certificate_id = c.id;
$$;

CREATE FUNCTION public.certificate_journey(_organization_id uuid, _batch_id uuid, _course text, _template_id uuid, _from date, _to date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH steps AS MATERIALIZED (SELECT * FROM public.certificate_steps(_organization_id, _batch_id, _course, _template_id, _from, _to)
  ), events AS MATERIALIZED (
    SELECT v.*, v.verified_at AT TIME ZONE 'Asia/Kolkata' AS local_time FROM public.certificate_verifications AS v JOIN steps ON steps.id = v.certificate_id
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
      'visitors', count(DISTINCT (certificate_id, visitor)) FILTER (WHERE visitor IS NOT NULL), 'visitors_not_known', count(*) FILTER (WHERE visitor IS NULL)) FROM checks),
    'devices', coalesce((SELECT jsonb_object_agg(d.device, d.checks) FROM (SELECT coalesce(device, 'not_known') AS device, count(*) AS checks FROM checks GROUP BY 1) AS d), '{}'::jsonb),
    'hours', coalesce((SELECT jsonb_object_agg(h.hour, h.checks) FROM (SELECT extract(hour FROM local_time)::integer AS hour, count(*) AS checks FROM checks GROUP BY 1) AS h), '{}'::jsonb),
    'places', coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM (SELECT city, region, sum(checks) AS checks FROM places GROUP BY city, region ORDER BY (city IS NULL AND region IS NULL), sum(checks) DESC, city LIMIT 20) AS p), '[]'::jsonb),
    'months', coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.month) FROM months AS m), '[]'::jsonb),
    'emails', (SELECT jsonb_build_object('sent', count(*), 'delivered', count(*) FILTER (WHERE e.status = 'delivered'), 'opened', count(*) FILTER (WHERE e.opened_at IS NOT NULL), 'not_delivered', count(*) FILTER (WHERE e.status IN ('bounced', 'suppressed', 'failed', 'complained')))
      FROM public.certificate_emails AS e JOIN steps ON steps.id = e.certificate_id WHERE e.kind = 'certificate'),
    'introductions', (SELECT jsonb_build_object('shown', count(*) FILTER (WHERE e.event = 'shown'), 'pressed', count(*) FILTER (WHERE e.event = 'pressed'),
      -- The link carries the certificate's internal id, and a sign-up keeps the link it first came from. Only the total is given.
      'joined', (SELECT count(*) FROM auth.users AS u JOIN steps AS from_here ON from_here.id::text = u.raw_user_meta_data->>'utm_campaign' WHERE u.raw_user_meta_data->>'utm_source' = 'certificate' AND u.email_confirmed_at IS NOT NULL))
      FROM public.scan_offer_events AS e JOIN steps ON steps.id = e.certificate_id WHERE e.offer_id IS NULL))
  FROM steps AS s;
$$;

-- Free and Starter get the two basic counts. The limit is here, not only on the screen.
CREATE FUNCTION public.get_certificate_journey(_organization_id uuid, _batch_id uuid DEFAULT NULL, _course text DEFAULT NULL, _template_id uuid DEFAULT NULL, _from date DEFAULT NULL, _to date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  IF _to < _from THEN RAISE EXCEPTION 'The last day is before the first day' USING ERRCODE = 'PT400'; END IF;
  result := public.certificate_journey(_organization_id, _batch_id, _course, _template_id, _from, _to);
  IF NOT public.has_growth_plan(_organization_id) THEN RETURN jsonb_build_object('full', false, 'issued', result->'issued', 'scans', result->'scans'); END IF;
  RETURN result || jsonb_build_object('full', true, 'courses', (SELECT coalesce(jsonb_agg(DISTINCT s.course) FILTER (WHERE s.course IS NOT NULL), '[]'::jsonb) FROM public.certificate_steps(_organization_id, NULL, NULL, NULL, NULL, NULL) AS s));
END;
$$;

-- People whose certificates brought the most checks and enquiries after they shared them.
CREATE FUNCTION public.get_top_sharers(_organization_id uuid, _from date DEFAULT NULL, _to date DEFAULT NULL)
RETURNS TABLE(id uuid, recipient_name text, code text, course text, shares bigint, checks bigint, leads bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.require_growth_plan(_organization_id);
  RETURN QUERY SELECT s.id, s.recipient_name, s.code, s.course, s.shares, s.checks, s.leads FROM public.certificate_steps(_organization_id, NULL, NULL, NULL, _from, _to) AS s
  WHERE s.shares > 0 AND s.checks > 0 ORDER BY s.leads DESC, s.checks DESC, s.shares DESC, s.code LIMIT 10;
END;
$$;

CREATE FUNCTION public.compare_certificates(_organization_id uuid, _by text, _from date DEFAULT NULL, _to date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.require_feature('comparisons'); PERFORM public.require_growth_plan(_organization_id);
  IF _by IS NULL OR _by NOT IN ('batch', 'course', 'template', 'month', 'branch') THEN RAISE EXCEPTION 'Choose what to compare' USING ERRCODE = 'PT400'; END IF;
  IF _by = 'branch' AND public.organization_plan(_organization_id) NOT IN ('institute', 'enterprise') THEN RAISE EXCEPTION 'Comparing branches comes with the Institute plan' USING ERRCODE = 'PT403'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(g) - 'key' ORDER BY CASE WHEN _by = 'month' THEN g.key END DESC, g.issued DESC, g.name, g.key), '[]'::jsonb) FROM (
    SELECT k.key, coalesce(max(CASE _by WHEN 'batch' THEN b.name WHEN 'template' THEN t.name ELSE k.key END), 'Not given') AS name, count(*) AS issued, count(*) FILTER (WHERE s.shared) AS shared, count(*) FILTER (WHERE s.checked) AS checked,
      sum(s.checks) AS scans, sum(s.leads) AS leads, sum(s.admitted) AS admitted
    FROM public.certificate_steps(_organization_id, NULL, NULL, NULL, _from, _to) AS s
    CROSS JOIN LATERAL (SELECT CASE _by WHEN 'batch' THEN s.batch_id::text WHEN 'course' THEN s.course WHEN 'template' THEN s.template_id::text WHEN 'branch' THEN s.branch ELSE to_char(s.issued_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') END AS key) AS k
    LEFT JOIN public.certificate_batches AS b ON b.id = s.batch_id LEFT JOIN public.templates AS t ON t.id = s.template_id
    GROUP BY k.key ORDER BY CASE WHEN _by = 'month' THEN k.key END DESC, count(*) DESC, k.key LIMIT 50) AS g);
END;
$$;

-- Compared with other organisations of about the same size. Empty means never: the number is a decision for the business, not for the code.
ALTER TABLE public.product_settings ADD COLUMN benchmark_min_organizations integer CHECK (benchmark_min_organizations >= 5);
CREATE FUNCTION public.get_benchmark(_organization_id uuid)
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
    WHERE NOT o.is_test AND o.id <> _organization_id AND c.status <> 'draft' AND c.issued_at > now() - interval '1 year'
  ), others AS (
    SELECT avg(i.shared::integer) AS shared, avg(i.checked::integer) AS checked FROM issued AS i GROUP BY i.organization_id
    HAVING count(*) >= 100 AND (CASE WHEN count(*) >= 2000 THEN 3 WHEN count(*) >= 500 THEN 2 ELSE 1 END) = (CASE WHEN mine >= 2000 THEN 3 WHEN mine >= 500 THEN 2 ELSE 1 END)
  )
  SELECT CASE WHEN count(*) >= needed THEN jsonb_build_object('organizations', count(*),
    'shared', round(percentile_cont(0.5) WITHIN GROUP (ORDER BY o.shared)::numeric, 3), 'checked', round(percentile_cont(0.5) WITHIN GROUP (ORDER BY o.checked)::numeric, 3)) END INTO result FROM others AS o;
  RETURN result;
END;
$$;

-- The two wordings of an offer are split by certificate, so certificates are what is counted. A repeat visit is not a second result.
-- People look at this often, which makes a lucky lead more likely, so it takes 99% certainty and 100 certificates on each side to name a winner.
CREATE FUNCTION public.get_offer_results(_offer_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  o public.scan_offers;
  sides jsonb;
  na numeric; nb numeric; xa numeric; xb numeric; pooled numeric; gap numeric;
  winner text;
BEGIN
  SELECT * INTO o FROM public.scan_offers WHERE id = _offer_id;
  IF NOT FOUND OR NOT public.is_org_admin(auth.uid(), o.organization_id) THEN RAISE EXCEPTION 'Offer unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.require_growth_plan(o.organization_id);
  SELECT jsonb_object_agg(s.side, jsonb_build_object(
    'shown', (SELECT count(DISTINCT e.certificate_id) FROM public.scan_offer_events AS e WHERE e.offer_id = o.id AND e.variant = s.side AND e.event = 'shown'),
    'pressed', (SELECT count(DISTINCT e.certificate_id) FROM public.scan_offer_events AS e WHERE e.offer_id = o.id AND e.variant = s.side AND e.event = 'pressed'),
    'answered', (SELECT count(DISTINCT l.certificate_id) FROM public.scan_leads AS l WHERE l.offer_id = o.id AND l.variant = s.side),
    'leads', (SELECT count(*) FROM public.scan_leads AS l WHERE l.offer_id = o.id AND l.variant = s.side),
    'admitted', (SELECT count(*) FROM public.scan_leads AS l WHERE l.offer_id = o.id AND l.variant = s.side AND l.status = 'admitted'))) INTO sides
  FROM (VALUES ('a'), ('b')) AS s(side);
  IF o.headline_b IS NOT NULL OR o.line_b IS NOT NULL THEN
    na := (sides->'a'->>'shown')::numeric; nb := (sides->'b'->>'shown')::numeric;
    xa := least(na, (sides->'a'->>CASE WHEN o.action = 'form' THEN 'answered' ELSE 'pressed' END)::numeric); xb := least(nb, (sides->'b'->>CASE WHEN o.action = 'form' THEN 'answered' ELSE 'pressed' END)::numeric);
    IF na >= 100 AND nb >= 100 AND xa + xb >= 20 AND xa + xb < na + nb THEN
      pooled := (xa + xb) / (na + nb); gap := (xa / na - xb / nb) / sqrt(pooled * (1 - pooled) * (1 / na + 1 / nb));
      winner := CASE WHEN gap > 2.576 THEN 'a' WHEN gap < -2.576 THEN 'b' END;
    END IF;
  END IF;
  RETURN jsonb_build_object('compares', o.headline_b IS NOT NULL OR o.line_b IS NOT NULL, 'sides', sides, 'winner', winner, 'enough', coalesce(na >= 100 AND nb >= 100 AND xa + xb >= 20, false),
    'statuses', (SELECT jsonb_build_object('new', count(*) FILTER (WHERE l.status = 'new'), 'contacted', count(*) FILTER (WHERE l.status = 'contacted'), 'admitted', count(*) FILTER (WHERE l.status = 'admitted'), 'not_interested', count(*) FILTER (WHERE l.status = 'not_interested')) FROM public.scan_leads AS l WHERE l.offer_id = o.id),
    'cost_per_lead_paise', (SELECT round(o.spend_paise::numeric / nullif(count(*), 0)) FROM public.scan_leads AS l WHERE l.offer_id = o.id));
END;
$$;

-- Three numbers and one thing to do.
CREATE FUNCTION public.report_facts(_organization_id uuid, _starts timestamptz, _ends timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  issued integer; scans integer; shares integer; leads integer; waiting integer; tried integer; failed integer;
BEGIN
  SELECT count(*) INTO issued FROM public.certificates AS c WHERE c.organization_id = _organization_id AND c.status <> 'draft' AND c.issued_at >= _starts AND c.issued_at < _ends;
  SELECT count(*) FILTER (WHERE v.event_type = 'verification'), count(*) FILTER (WHERE v.event_type IN ('share', 'linkedin')) INTO scans, shares
  FROM public.certificate_verifications AS v JOIN public.certificates AS c ON c.id = v.certificate_id WHERE c.organization_id = _organization_id AND v.verified_at >= _starts AND v.verified_at < _ends;
  SELECT count(*) FILTER (WHERE l.created_at >= _starts AND l.created_at < _ends), count(*) FILTER (WHERE l.status = 'new' AND l.anonymised_at IS NULL) INTO leads, waiting FROM public.scan_leads AS l WHERE l.organization_id = _organization_id;
  SELECT count(*), count(*) FILTER (WHERE e.status IN ('bounced', 'suppressed', 'failed', 'complained')) INTO tried, failed FROM public.certificate_emails AS e
  WHERE e.organization_id = _organization_id AND e.kind = 'certificate' AND e.created_at >= _starts AND e.created_at < _ends;
  RETURN jsonb_build_object('issued', issued, 'scans', scans, 'leads', leads, 'shares', shares, 'action', CASE
    WHEN waiting > 0 THEN format('Do this next: contact the %s people who asked and have not been contacted yet.', waiting)
    WHEN failed > 0 AND failed * 20 >= tried THEN format('Do this next: %s emails did not arrive. Correct the addresses and send them again.', failed)
    WHEN issued >= 20 AND shares * 20 < issued THEN 'Do this next: few people shared their certificate. Turn on the reminder that asks them to.'
    WHEN scans >= 20 AND public.feature_on('scan_offers') AND NOT EXISTS (SELECT 1 FROM public.scan_offers AS o WHERE o.organization_id = _organization_id AND o.status = 'live') THEN format('Do this next: people checked your certificates %s times and saw no offer from you. Add one.', scans)
    WHEN issued = 0 THEN 'Do this next: issue the certificates for your latest batch.'
    ELSE 'Do this next: email the next batch as soon as you issue it, so everyone gets their own link.' END);
END;
$$;
-- Sent in the first days of a month or week, so turning it on late does not send an old one.
CREATE FUNCTION public.queue_reports()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  item record;
  facts jsonb;
  queued integer := 0;
BEGIN
  IF NOT public.feature_on('email_automations') THEN RETURN 0; END IF;
  FOR item IN
    SELECT s.organization_id, p.starts, p.ends, p.label, p.key FROM public.email_settings AS s
    CROSS JOIN LATERAL (
      SELECT (date_trunc('month', today) - interval '1 month')::date AS starts, date_trunc('month', today)::date AS ends, to_char(date_trunc('month', today) - interval '1 month', 'FMMonth YYYY') AS label, 'month' AS key
      WHERE s.monthly_report AND extract(day FROM today) <= 7 AND public.has_growth_plan(s.organization_id)
      UNION ALL
      SELECT (date_trunc('week', today) - interval '7 days')::date, date_trunc('week', today)::date, 'the week of ' || to_char(date_trunc('week', today) - interval '7 days', 'FMDD FMMonth'), 'week'
      WHERE s.weekly_report AND extract(isodow FROM today) <= 3 AND public.organization_plan(s.organization_id) IN ('institute', 'enterprise')) AS p
    WHERE NOT EXISTS (SELECT 1 FROM public.issuer_emails AS e WHERE e.dedupe = 'report:' || s.organization_id || ':' || p.key || ':' || p.starts)
  LOOP
    facts := public.report_facts(item.organization_id, item.starts::timestamp AT TIME ZONE 'Asia/Kolkata', item.ends::timestamp AT TIME ZONE 'Asia/Kolkata');
    IF (facts->>'issued')::integer + (facts->>'scans')::integer + (facts->>'leads')::integer = 0 THEN CONTINUE; END IF; -- nothing to say
    PERFORM public.queue_issuer_email(item.organization_id, 'monthly_report', 'report:' || item.organization_id || ':' || item.key || ':' || item.starts, facts || jsonb_build_object('month', item.label));
    queued := queued + 1;
  END LOOP;
  RETURN queued;
END;
$$;

-- At most one alert about checks each week, and one about delivery for each batch.
CREATE FUNCTION public.run_alerts()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE item record; sent integer := 0;
BEGIN
  IF NOT public.feature_on('alerts') THEN RETURN 0; END IF;
  FOR item IN
    SELECT c.organization_id AS org, count(*) FILTER (WHERE v.verified_at > now() - interval '1 day') AS today, round(count(*) FILTER (WHERE v.verified_at <= now() - interval '1 day') / 28.0) AS usual
    FROM public.certificate_verifications AS v JOIN public.certificates AS c ON c.id = v.certificate_id
    WHERE v.event_type = 'verification' AND v.verified_at > now() - interval '29 days' GROUP BY c.organization_id
    HAVING count(*) FILTER (WHERE v.verified_at > now() - interval '1 day') >= greatest(50, 5 * count(*) FILTER (WHERE v.verified_at <= now() - interval '1 day') / 28.0)
  LOOP
    IF public.has_growth_plan(item.org) AND coalesce((SELECT s.notify_scan_spike FROM public.email_settings AS s WHERE s.organization_id = item.org), true)
      AND NOT EXISTS (SELECT 1 FROM public.issuer_emails AS e WHERE e.organization_id = item.org AND e.kind = 'scan_spike' AND e.created_at > now() - interval '7 days') THEN
      PERFORM public.queue_issuer_email(item.org, 'scan_spike', 'spike:' || item.org || ':' || (now() AT TIME ZONE 'Asia/Kolkata')::date, jsonb_build_object('today', item.today, 'usual', item.usual));
      sent := sent + 1;
    END IF;
  END LOOP;
  FOR item IN
    SELECT e.organization_id AS org, e.batch_id, max(b.name) AS name, count(*) AS tried, count(*) FILTER (WHERE e.status IN ('bounced', 'suppressed', 'failed', 'complained')) AS failed
    FROM public.certificate_emails AS e JOIN public.certificate_batches AS b ON b.id = e.batch_id WHERE e.kind = 'certificate' AND e.created_at > now() - interval '3 days'
    GROUP BY e.organization_id, e.batch_id HAVING count(*) FILTER (WHERE e.status IN ('bounced', 'suppressed', 'failed', 'complained')) >= greatest(3, count(*) * 0.1)
  LOOP
    IF coalesce((SELECT s.notify_delivery FROM public.email_settings AS s WHERE s.organization_id = item.org), true) AND NOT EXISTS (SELECT 1 FROM public.issuer_emails AS e WHERE e.dedupe = 'delivery:' || item.batch_id) THEN
      PERFORM public.queue_issuer_email(item.org, 'delivery_problem', 'delivery:' || item.batch_id, jsonb_build_object('sent', item.tried, 'failed', item.failed, 'batch', item.name));
      sent := sent + 1;
    END IF;
  END LOOP;
  RETURN sent;
END;
$$;

-- Whether anyone uses the reports. No names, only which report and when.
CREATE TABLE public.report_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  event text NOT NULL CHECK (event IN ('analytics_viewed', 'analytics_exported', 'comparison_viewed', 'benchmark_viewed', 'export_started', 'export_completed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.report_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.report_events FROM PUBLIC, anon, authenticated, service_role;
CREATE FUNCTION public.log_report_event(_organization_id uuid, _event text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.report_events (organization_id, event) SELECT _organization_id, _event WHERE public.is_org_admin(auth.uid(), _organization_id);
$$;

-- As before, but reminders are not counted as certificates sent.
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
      SELECT e.batch_id, CASE WHEN e.status = 'delivered' THEN 'email_delivered'
        WHEN e.status IN ('bounced', 'suppressed', 'failed', 'complained') THEN 'email_problem' ELSE 'email_waiting' END, e.certificate_id
      FROM public.certificate_emails AS e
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

REVOKE ALL ON FUNCTION public.certificate_branch(jsonb), public.certificate_steps(uuid, uuid, text, uuid, date, date), public.certificate_journey(uuid, uuid, text, uuid, date, date),
  public.get_certificate_journey(uuid, uuid, text, uuid, date, date), public.get_top_sharers(uuid, date, date), public.compare_certificates(uuid, text, date, date), public.get_benchmark(uuid),
  public.get_offer_results(uuid), public.report_facts(uuid, timestamptz, timestamptz), public.queue_reports(), public.run_alerts(), public.log_report_event(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_certificate_journey(uuid, uuid, text, uuid, date, date), public.get_top_sharers(uuid, date, date), public.compare_certificates(uuid, text, date, date),
  public.get_benchmark(uuid), public.get_offer_results(uuid), public.log_report_event(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.queue_reports(), public.run_alerts() TO service_role;
