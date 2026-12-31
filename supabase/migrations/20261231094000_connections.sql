-- Webhooks, API keys and a CRM for Growth and above. Off until the connections switch is on.
CREATE TABLE public.webhooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  url text NOT NULL CHECK (char_length(url) <= 500 AND url ~ '^https://([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,24}(/|\?|$)'),
  events text[] NOT NULL CHECK (cardinality(events) > 0 AND events <@ ARRAY['lead.created', 'lead.updated', 'certificate.expiring', 'certificate.expired', 'certificate.extended']),
  secret text NOT NULL,
  stopped_at timestamptz, -- after too many failures in a row
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX webhooks_organization_idx ON public.webhooks(organization_id);
CREATE TABLE public.webhook_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  webhook_id uuid REFERENCES public.webhooks(id) ON DELETE CASCADE, -- empty for the CRM
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  event text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'sending', 'delivered', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  next_try timestamptz NOT NULL DEFAULT now(),
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX webhook_deliveries_waiting_idx ON public.webhook_deliveries(next_try) WHERE status IN ('waiting', 'sending');
CREATE INDEX webhook_deliveries_organization_idx ON public.webhook_deliveries(organization_id, created_at DESC);
CREATE TABLE public.api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  key_hash text NOT NULL UNIQUE, -- the key itself is shown once and never kept
  ending text NOT NULL,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.api_calls (
  key_id uuid NOT NULL REFERENCES public.api_keys(id) ON DELETE CASCADE,
  minute timestamptz NOT NULL,
  calls integer NOT NULL DEFAULT 1,
  PRIMARY KEY (key_id, minute)
);
CREATE TABLE public.crm_connections (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('zoho')),
  accounts_url text NOT NULL,
  api_url text NOT NULL,
  refresh_token text NOT NULL,
  problem text,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Ties the CRM's answer to the person who started connecting. Used once, within ten minutes.
CREATE TABLE public.crm_states (
  state uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
DO $$ DECLARE name text; BEGIN
  FOREACH name IN ARRAY ARRAY['webhooks', 'webhook_deliveries', 'api_keys', 'api_calls', 'crm_connections', 'crm_states'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated, service_role', name);
  END LOOP;
END $$;

CREATE FUNCTION public.require_connections(_organization_id uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.require_feature('connections');
  PERFORM public.require_growth_plan(_organization_id);
END;
$$;
CREATE FUNCTION public.random_secret()
RETURNS text LANGUAGE sql VOLATILE SET search_path = '' AS $$
  SELECT encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')), 'hex');
$$;
-- Returns the signing secret, once.
CREATE FUNCTION public.add_webhook(_organization_id uuid, _url text, _events text[])
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE made text := 'whsec_' || public.random_secret();
BEGIN
  PERFORM public.require_connections(_organization_id);
  IF (SELECT count(*) FROM public.webhooks AS w WHERE w.organization_id = _organization_id) >= 5 THEN RAISE EXCEPTION 'You can have five webhooks. Remove one first.' USING ERRCODE = 'PT409'; END IF;
  INSERT INTO public.webhooks (organization_id, url, events, secret) VALUES (_organization_id, btrim(_url), _events, made);
  RETURN made;
END;
$$;
CREATE FUNCTION public.add_api_key(_organization_id uuid, _name text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE made text := 'qk_' || public.random_secret();
BEGIN
  PERFORM public.require_connections(_organization_id);
  IF (SELECT count(*) FROM public.api_keys AS k WHERE k.organization_id = _organization_id AND k.revoked_at IS NULL) >= 5 THEN RAISE EXCEPTION 'You can have five keys. Remove one first.' USING ERRCODE = 'PT409'; END IF;
  INSERT INTO public.api_keys (organization_id, name, key_hash, ending) VALUES (_organization_id, btrim(_name), encode(sha256(convert_to(made, 'UTF8')), 'hex'), right(made, 4));
  RETURN made;
END;
$$;
-- Removing works on any plan, so a connection never outlives a downgrade against someone's wish.
CREATE FUNCTION public.remove_connection(_organization_id uuid, _kind text, _id uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  IF _kind = 'webhook' THEN DELETE FROM public.webhooks WHERE id = _id AND organization_id = _organization_id;
  ELSIF _kind = 'key' THEN UPDATE public.api_keys SET revoked_at = now() WHERE id = _id AND organization_id = _organization_id AND revoked_at IS NULL;
  ELSIF _kind = 'crm' THEN DELETE FROM public.crm_connections WHERE organization_id = _organization_id;
  ELSE RAISE EXCEPTION 'Unknown connection' USING ERRCODE = 'PT400'; END IF;
END;
$$;
CREATE FUNCTION public.restart_webhook(_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.webhooks AS w SET stopped_at = NULL WHERE w.id = _id AND public.is_org_admin(auth.uid(), w.organization_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Webhook unavailable' USING ERRCODE = '42501'; END IF;
END;
$$;
CREATE FUNCTION public.list_connections(_organization_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('allowed', public.has_growth_plan(_organization_id),
    'webhooks', coalesce((SELECT jsonb_agg(jsonb_build_object('id', w.id, 'url', w.url, 'events', w.events, 'stopped', w.stopped_at IS NOT NULL) ORDER BY w.created_at) FROM public.webhooks AS w WHERE w.organization_id = _organization_id), '[]'::jsonb),
    'keys', coalesce((SELECT jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'ending', k.ending, 'last_used_at', k.last_used_at) ORDER BY k.created_at) FROM public.api_keys AS k WHERE k.organization_id = _organization_id AND k.revoked_at IS NULL), '[]'::jsonb),
    'crm', (SELECT jsonb_build_object('provider', c.provider, 'problem', c.problem) FROM public.crm_connections AS c WHERE c.organization_id = _organization_id),
    'recent', coalesce((SELECT jsonb_agg(to_jsonb(d)) FROM (SELECT d.id, d.event, d.status, d.attempts, d.detail, d.created_at FROM public.webhook_deliveries AS d WHERE d.organization_id = _organization_id ORDER BY d.created_at DESC LIMIT 20) AS d), '[]'::jsonb))
  WHERE public.is_org_admin(auth.uid(), _organization_id);
$$;

-- Used only by other database functions.
CREATE FUNCTION public.queue_webhook(_organization_id uuid, _event text, _payload jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.webhook_deliveries (webhook_id, organization_id, event, payload)
  SELECT w.id, _organization_id, _event, _payload FROM public.webhooks AS w
  WHERE w.organization_id = _organization_id AND _event = ANY (w.events) AND w.stopped_at IS NULL AND public.feature_on('connections') AND public.has_growth_plan(_organization_id)
  UNION ALL
  SELECT NULL, _organization_id, _event, _payload FROM public.crm_connections AS c
  WHERE c.organization_id = _organization_id AND _event = 'lead.created' AND public.feature_on('connections') AND public.has_growth_plan(_organization_id);
$$;
CREATE FUNCTION public.send_lead_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.anonymised_at IS NOT NULL THEN RETURN NULL; END IF;
  PERFORM public.queue_webhook(NEW.organization_id, CASE TG_OP WHEN 'INSERT' THEN 'lead.created' ELSE 'lead.updated' END,
    jsonb_build_object('id', NEW.id, 'name', NEW.name, 'phone', NEW.phone, 'status', NEW.status, 'doubtful', NEW.doubtful, 'consent', NEW.consent, 'created_at', NEW.created_at,
      'offer', (SELECT o.headline FROM public.scan_offers AS o WHERE o.id = NEW.offer_id),
      'course', (SELECT public.certificate_course(c.recipient_data) FROM public.certificates AS c WHERE c.id = NEW.certificate_id)));
  RETURN NULL;
END;
$$;
CREATE TRIGGER send_new_lead AFTER INSERT ON public.scan_leads FOR EACH ROW EXECUTE FUNCTION public.send_lead_event();
CREATE TRIGGER send_changed_lead AFTER UPDATE OF status ON public.scan_leads FOR EACH ROW WHEN (OLD.status <> NEW.status) EXECUTE FUNCTION public.send_lead_event();

CREATE FUNCTION public.claim_webhook_deliveries()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
  WITH due AS (
    SELECT d.id FROM public.webhook_deliveries AS d WHERE d.status IN ('waiting', 'sending') AND d.next_try <= now() ORDER BY d.next_try LIMIT 50 FOR UPDATE SKIP LOCKED
  ), taken AS (
    -- A sender that stops half way leaves the rest to be tried again in two minutes. The same id is sent, so a receiver can spot a repeat.
    UPDATE public.webhook_deliveries AS d SET status = 'sending', attempts = d.attempts + 1, next_try = now() + interval '2 minutes' FROM due WHERE d.id = due.id RETURNING d.*
  )
  SELECT jsonb_agg(jsonb_build_object('id', t.id, 'event', t.event, 'created_at', t.created_at, 'payload', t.payload, 'url', w.url, 'secret', w.secret,
    'crm', CASE WHEN t.webhook_id IS NULL THEN (SELECT jsonb_build_object('accounts_url', c.accounts_url, 'api_url', c.api_url, 'refresh_token', c.refresh_token) FROM public.crm_connections AS c WHERE c.organization_id = t.organization_id) END))
  INTO result FROM taken AS t LEFT JOIN public.webhooks AS w ON w.id = t.webhook_id;
  RETURN result;
END;
$$;
CREATE FUNCTION public.finish_webhook_delivery(_id uuid, _delivered boolean, _detail text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE item public.webhook_deliveries;
BEGIN
  UPDATE public.webhook_deliveries SET detail = left(_detail, 200),
    status = CASE WHEN _delivered THEN 'delivered' WHEN attempts >= 6 THEN 'failed' ELSE 'waiting' END,
    -- 1, 5, 25 minutes, then 2 and 10 hours.
    next_try = now() + make_interval(mins => power(5, least(attempts, 5) - 1)::integer),
    payload = CASE WHEN _delivered OR attempts >= 6 THEN payload - 'name' - 'phone' ELSE payload END -- kept only while it is still needed
  WHERE id = _id AND status = 'sending' RETURNING * INTO item;
  IF item.status = 'failed' AND item.webhook_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM (SELECT d.status FROM public.webhook_deliveries AS d
      WHERE d.webhook_id = item.webhook_id AND d.status IN ('delivered', 'failed') ORDER BY d.next_try DESC LIMIT 10) AS last WHERE last.status = 'delivered')
    AND (SELECT count(*) FROM public.webhook_deliveries AS d WHERE d.webhook_id = item.webhook_id AND d.status = 'failed') >= 10 THEN
    UPDATE public.webhooks SET stopped_at = now() WHERE id = item.webhook_id;
  END IF;
  IF item.webhook_id IS NULL THEN UPDATE public.crm_connections SET problem = CASE WHEN _delivered THEN NULL ELSE left(_detail, 200) END WHERE organization_id = item.organization_id; END IF;
END;
$$;

CREATE FUNCTION public.start_crm_connection(_organization_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE made uuid;
BEGIN
  PERFORM public.require_connections(_organization_id);
  DELETE FROM public.crm_states WHERE created_at < now() - interval '10 minutes';
  INSERT INTO public.crm_states (organization_id) VALUES (_organization_id) RETURNING state INTO made;
  RETURN made;
END;
$$;
CREATE FUNCTION public.use_crm_state(_state uuid)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  DELETE FROM public.crm_states WHERE state = _state AND created_at > now() - interval '10 minutes' RETURNING organization_id;
$$;
CREATE FUNCTION public.save_crm_connection(_organization_id uuid, _accounts_url text, _api_url text, _refresh_token text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.crm_connections (organization_id, provider, accounts_url, api_url, refresh_token) VALUES (_organization_id, 'zoho', _accounts_url, _api_url, _refresh_token)
  ON CONFLICT (organization_id) DO UPDATE SET accounts_url = excluded.accounts_url, api_url = excluded.api_url, refresh_token = excluded.refresh_token, problem = NULL;
$$;

-- The API. 60 calls a minute for each key. The plan is checked on every call, so a downgrade takes effect at once.
CREATE FUNCTION public.use_api_key(_key_hash text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  found_key public.api_keys;
  used integer;
BEGIN
  SELECT * INTO found_key FROM public.api_keys AS k WHERE k.key_hash = _key_hash AND k.revoked_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'This key is not valid' USING ERRCODE = 'PT401'; END IF;
  PERFORM public.require_feature('connections'); PERFORM public.require_growth_plan(found_key.organization_id);
  INSERT INTO public.api_calls AS a (key_id, minute) VALUES (found_key.id, date_trunc('minute', now()))
  ON CONFLICT (key_id, minute) DO UPDATE SET calls = a.calls + 1 RETURNING calls INTO used;
  IF used > 60 THEN RAISE EXCEPTION 'Too many calls. Wait a minute.' USING ERRCODE = 'PT429'; END IF;
  DELETE FROM public.api_calls WHERE key_id = found_key.id AND minute < now() - interval '1 hour';
  UPDATE public.api_keys SET last_used_at = now() WHERE id = found_key.id;
  RETURN found_key.organization_id;
END;
$$;
CREATE FUNCTION public.api_read(_key_hash text, _what text, _after timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE org uuid := public.use_api_key(_key_hash);
BEGIN
  IF _what = 'stats' THEN RETURN public.certificate_journey(org, NULL, NULL, NULL, NULL, NULL); END IF;
  IF _what = 'leads' THEN
    RETURN (SELECT jsonb_build_object('leads', coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.created_at, l.id), '[]'::jsonb)) FROM (
      SELECT l.id, l.name, l.phone, l.status, l.doubtful, l.consent, l.created_at, o.headline AS offer FROM public.scan_leads AS l LEFT JOIN public.scan_offers AS o ON o.id = l.offer_id
      WHERE l.organization_id = org AND (_after IS NULL OR l.created_at > _after) ORDER BY l.created_at, l.id LIMIT 200) AS l);
  END IF;
  IF _what = 'certificates' THEN
    IF public.organization_plan(org) NOT IN ('institute', 'enterprise') THEN RAISE EXCEPTION 'Exporting records through the API comes with the Institute plan' USING ERRCODE = 'PT403'; END IF;
    RETURN (SELECT jsonb_build_object('certificates', coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.issued_at, c.code), '[]'::jsonb)) FROM (
      SELECT c.serial_number AS code, c.recipient_name, c.status, c.issued_at, c.valid_until, public.certificate_course(c.recipient_data) AS course, c.verification_token,
        (SELECT count(*) FROM public.certificate_verifications AS v WHERE v.certificate_id = c.id AND v.event_type = 'verification') AS checks
      FROM public.certificates AS c WHERE c.organization_id = org AND c.status <> 'draft' AND (_after IS NULL OR c.issued_at > _after)
      -- A batch shares one time, so a page ends only between batches.
      ORDER BY c.issued_at FETCH FIRST 500 ROWS WITH TIES) AS c);
  END IF;
  RAISE EXCEPTION 'Not found' USING ERRCODE = 'PT404';
END;
$$;

REVOKE ALL ON FUNCTION public.require_connections(uuid), public.random_secret(), public.add_webhook(uuid, text, text[]), public.add_api_key(uuid, text), public.remove_connection(uuid, text, uuid),
  public.restart_webhook(uuid), public.list_connections(uuid), public.queue_webhook(uuid, text, jsonb), public.send_lead_event(), public.claim_webhook_deliveries(),
  public.finish_webhook_delivery(uuid, boolean, text), public.start_crm_connection(uuid), public.use_crm_state(uuid), public.save_crm_connection(uuid, text, text, text),
  public.use_api_key(text), public.api_read(text, text, timestamptz) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.add_webhook(uuid, text, text[]), public.add_api_key(uuid, text), public.remove_connection(uuid, text, uuid), public.restart_webhook(uuid),
  public.list_connections(uuid), public.start_crm_connection(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_webhook_deliveries(), public.finish_webhook_delivery(uuid, boolean, text), public.use_crm_state(uuid),
  public.save_crm_connection(uuid, text, text, text), public.api_read(text, text, timestamptz) TO service_role;
