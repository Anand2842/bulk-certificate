-- Outreach to people who are not customers yet is kept apart from certificate emails. It has its own stop list, limits and pause.
-- What delivery learns reaches outreach: nobody who bounced, reported spam or stopped an institute's emails is contacted.
-- Nothing goes the other way: no certificate function reads these tables, so a problem here cannot hold up a certificate.
CREATE TABLE public.outreach_lane (
  only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
  paused_at timestamptz DEFAULT now(),
  reason text DEFAULT 'Not started yet',
  daily_limit integer NOT NULL DEFAULT 5 CHECK (daily_limit BETWEEN 1 AND 50)
);
INSERT INTO public.outreach_lane DEFAULT VALUES;
CREATE TABLE public.outreach_stops (
  email text PRIMARY KEY,
  reason text NOT NULL CHECK (reason IN ('unsubscribed', 'complained', 'bounced')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.outreach_sends (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL,
  cleared_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX outreach_sends_email_idx ON public.outreach_sends(email);
CREATE INDEX outreach_sends_time_idx ON public.outreach_sends(cleared_at);
ALTER TABLE public.outreach_lane ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outreach_stops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outreach_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.outreach_lane, public.outreach_stops, public.outreach_sends FROM PUBLIC, anon, authenticated, service_role;

-- Which of these addresses may be written to today. Each one it clears counts towards the limits, so ask just before sending.
-- For support staff, and for the outreach function, which has no signed-in person.
CREATE FUNCTION public.clear_outreach(_emails text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  lane public.outreach_lane;
  room integer;
  result jsonb;
BEGIN
  IF auth.uid() IS NOT NULL THEN PERFORM public.require_support(); END IF;
  IF cardinality(_emails) > 1000 THEN RAISE EXCEPTION 'Check up to 1,000 addresses at a time' USING ERRCODE = 'PT400'; END IF;
  SELECT * INTO lane FROM public.outreach_lane FOR UPDATE; -- one check at a time
  IF lane.paused_at IS NOT NULL THEN RETURN jsonb_build_object('paused', lane.reason, 'send', '[]'::jsonb, 'skip', '[]'::jsonb); END IF;
  room := lane.daily_limit - (SELECT count(*) FROM public.outreach_sends AS s
    WHERE s.cleared_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata');

  WITH asked AS (
    SELECT lower(btrim(a.email)) AS email, min(a.at) AS at FROM unnest(_emails) WITH ORDINALITY AS a(email, at) WHERE btrim(a.email) <> '' GROUP BY 1
  ), checked AS (
    SELECT a.*, CASE
      WHEN NOT public.valid_email_address(a.email) THEN 'not an email address'
      WHEN EXISTS (SELECT 1 FROM public.outreach_stops AS s WHERE s.email = a.email) OR EXISTS (SELECT 1 FROM public.email_suppressions AS s WHERE s.email = a.email)
        OR EXISTS (SELECT 1 FROM public.email_opt_outs AS o WHERE o.email = a.email) THEN 'do not contact'
      -- One email before the launch and one after it.
      WHEN (SELECT count(*) FROM public.outreach_sends AS s WHERE s.email = a.email) >= 2 THEN 'already had two emails'
      WHEN EXISTS (SELECT 1 FROM public.outreach_sends AS s WHERE s.email = a.email AND s.cleared_at > now() - interval '3 days') THEN 'had an email in the last 3 days' END AS why
    FROM asked AS a
  ), placed AS (
    SELECT c.email, c.at, coalesce(c.why, CASE WHEN row_number() OVER (PARTITION BY c.why IS NULL ORDER BY c.at) > room THEN 'over today''s limit' END) AS why FROM checked AS c
  ), cleared AS (
    INSERT INTO public.outreach_sends (email) SELECT p.email FROM placed AS p WHERE p.why IS NULL RETURNING email
  )
  SELECT jsonb_build_object('paused', NULL,
    'send', coalesce((SELECT jsonb_agg(c.email) FROM cleared AS c), '[]'::jsonb),
    'skip', coalesce(jsonb_agg(jsonb_build_object('email', p.email, 'why', p.why) ORDER BY p.at) FILTER (WHERE p.why IS NOT NULL), '[]'::jsonb)) INTO result FROM placed AS p;
  RETURN result;
END;
$$;

-- Someone unsubscribed, replied STOP, bounced or reported spam. One spam report pauses all outreach until a person has looked.
CREATE FUNCTION public.record_outreach_stop(_email text, _reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE address text := lower(btrim(_email));
BEGIN
  IF auth.uid() IS NOT NULL THEN PERFORM public.require_support(); END IF;
  IF coalesce(_reason, '') NOT IN ('unsubscribed', 'complained', 'bounced') THEN RAISE EXCEPTION 'Choose what happened' USING ERRCODE = 'PT400'; END IF;
  -- A spam report can arrive without a usable address. It still pauses outreach.
  IF coalesce(public.valid_email_address(address), false) THEN
    INSERT INTO public.outreach_stops AS s (email, reason) VALUES (address, _reason)
    ON CONFLICT (email) DO UPDATE SET reason = 'complained' WHERE excluded.reason = 'complained';
  ELSIF _reason <> 'complained' THEN RAISE EXCEPTION 'Enter a valid email address' USING ERRCODE = 'PT400';
  END IF;
  IF _reason = 'complained' THEN
    UPDATE public.outreach_lane SET paused_at = now(), reason = 'Someone reported an outreach email as spam' WHERE paused_at IS NULL;
  END IF;
  RETURN (SELECT paused_at IS NOT NULL FROM public.outreach_lane);
END;
$$;

CREATE FUNCTION public.support_outreach()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.require_support();
  RETURN (SELECT jsonb_build_object('paused_at', l.paused_at, 'reason', l.reason, 'daily_limit', l.daily_limit,
    'today', (SELECT count(*) FROM public.outreach_sends AS s WHERE s.cleared_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'),
    'stops', (SELECT count(*) FROM public.outreach_stops)) FROM public.outreach_lane AS l);
END;
$$;
CREATE FUNCTION public.support_set_outreach(_running boolean, _daily_limit integer, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := public.require_support();
BEGIN
  IF _daily_limit IS NULL OR _daily_limit NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Choose a daily limit from 1 to 50' USING ERRCODE = 'PT400'; END IF;
  UPDATE public.outreach_lane SET paused_at = CASE WHEN _running THEN NULL ELSE coalesce(paused_at, now()) END, reason = CASE WHEN _running THEN NULL ELSE _reason END, daily_limit = _daily_limit WHERE only_row;
  INSERT INTO public.support_actions (actor_id, action, detail, reason)
  VALUES (actor, 'set_outreach', jsonb_build_object('running', _running, 'daily_limit', _daily_limit), _reason);
END;
$$;

REVOKE ALL ON FUNCTION public.clear_outreach(text[]), public.record_outreach_stop(text, text), public.support_outreach(), public.support_set_outreach(boolean, integer, text)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.clear_outreach(text[]), public.record_outreach_stop(text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.support_outreach(), public.support_set_outreach(boolean, integer, text) TO authenticated;

-- As before, plus who the event is about. A copy that bounces or is reported blocks the address of the copy,
-- and does not change what happened to the recipient's own email.
DROP FUNCTION public.record_email_event(uuid, text, text, text, boolean);
CREATE FUNCTION public.record_email_event(_id uuid, _provider_id text, _status text, _detail text, _suppress boolean, _to text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  item public.certificate_emails;
  address text;
  steps text[] := ARRAY['queued', 'sending', 'sent', 'delayed', 'failed', 'delivered', 'bounced', 'suppressed', 'complained'];
BEGIN
  SELECT * INTO item FROM public.certificate_emails WHERE id = _id FOR UPDATE;
  IF FOUND THEN
    address := CASE WHEN lower(btrim(_to)) = lower(btrim(item.cc)) AND lower(btrim(_to)) <> lower(btrim(item.email)) THEN item.cc ELSE item.email END;
    IF address = item.email AND array_position(steps, _status) > array_position(steps, item.status) THEN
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
    VALUES (lower(btrim(address)), CASE WHEN _status = 'complained' THEN 'complained' ELSE 'bounced' END) ON CONFLICT DO NOTHING;
  END IF;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.record_email_event(uuid, text, text, text, boolean, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_email_event(uuid, text, text, text, boolean, text) TO service_role;
