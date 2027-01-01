-- Qertiva's card on Free and Starter certificates: what it brought, told to the issuer as totals.

-- Used only by the two functions after it. The card's link carries the certificate's internal id, and a sign-up keeps the link it first came from.
-- One or two sign-ups could point to a person the issuer knows, so they are not given.
CREATE FUNCTION public.introduction_counts(_organization_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('shown', count(*) FILTER (WHERE e.event = 'shown'), 'pressed', count(*) FILTER (WHERE e.event = 'pressed'),
    'joined', (SELECT CASE WHEN count(*) >= 3 THEN count(*) END FROM auth.users AS u JOIN public.certificates AS c ON c.id::text = u.raw_user_meta_data->>'utm_campaign'
      WHERE c.organization_id = _organization_id AND u.raw_user_meta_data->>'utm_source' = 'certificate' AND u.email_confirmed_at IS NOT NULL))
  FROM public.scan_offer_events AS e WHERE e.organization_id = _organization_id AND e.offer_id IS NULL;
$$;
-- For every plan, and only for the whole organisation: there is no batch, course or date to choose.
CREATE FUNCTION public.get_introductions(_organization_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  RETURN public.introduction_counts(_organization_id);
END;
$$;

-- As before, except for 'joined'.
CREATE OR REPLACE FUNCTION public.certificate_journey(_organization_id uuid, _batch_id uuid, _course text, _template_id uuid, _from date, _to date, _branch text DEFAULT NULL)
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
      -- Only for all certificates together: a batch of one would point to one person.
      'joined', CASE WHEN num_nonnulls(_batch_id, _course, _template_id, _from, _to, _branch) = 0 THEN public.introduction_counts(_organization_id)->'joined' END)
      FROM public.scan_offer_events AS e JOIN steps ON steps.id = e.certificate_id WHERE e.offer_id IS NULL))
  FROM steps AS s;
$$;

REVOKE ALL ON FUNCTION public.introduction_counts(uuid), public.get_introductions(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_introductions(uuid) TO authenticated;
