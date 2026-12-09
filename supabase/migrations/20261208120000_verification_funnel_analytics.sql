CREATE INDEX certificate_verifications_certificate_time_idx
ON public.certificate_verifications (certificate_id, verified_at) INCLUDE (event_type);

CREATE FUNCTION public.get_verification_funnel(_organization_id uuid, _days integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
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

REVOKE ALL ON FUNCTION public.get_verification_funnel(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_verification_funnel(uuid, integer) TO authenticated;
