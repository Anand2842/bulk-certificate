-- Events that can only be added, hold IDs and categories, and leave test organisations out. The names are explained in docs/event-map.md.

-- 1. What a visitor's browser calls itself is not kept. The kind of device is. The old address column was never filled in by the website.
UPDATE public.certificate_verifications SET device = public.device_class(user_agent) WHERE device IS NULL AND user_agent IS NOT NULL;
ALTER TABLE public.certificate_verifications DROP COLUMN user_agent, DROP COLUMN ip_address;

-- As before, without keeping the browser's name.
CREATE OR REPLACE FUNCTION public.log_certificate_verification(_token text, _user_agent text, _typed boolean DEFAULT NULL, _city text DEFAULT NULL, _region text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  digital uuid;
  printed uuid;
  result text;
BEGIN
  IF current_setting('transaction_read_only') = 'on' THEN RAISE EXCEPTION 'Use POST' USING ERRCODE = 'PT405'; END IF;
  SELECT c.id, CASE c.status WHEN 'active' THEN 'valid' ELSE c.status END INTO digital, result
  FROM public.verify_certificate_by_token(_token) AS c;
  IF digital IS NULL THEN
    SELECT i.id, CASE WHEN i.status <> 'active' THEN i.status WHEN i.valid_until <= now() THEN 'ended' ELSE 'valid' END
    INTO printed, result FROM public.print_issuances AS i
    WHERE i.verification_token = _token OR i.serial_number = _token LIMIT 1;
  END IF;
  IF digital IS NULL AND printed IS NULL THEN
    result := 'not_found';
    IF (SELECT count(*) FROM (SELECT 1 FROM public.certificate_verifications AS v
      WHERE v.outcome = 'not_found' AND v.verified_at > now() - interval '1 minute' LIMIT 300) AS recent) >= 300 THEN RETURN; END IF;
  ELSIF (SELECT count(*) FROM (SELECT 1 FROM public.certificate_verifications AS v
      WHERE (v.certificate_id = digital OR v.print_issuance_id = printed)
        AND v.verified_at > now() - interval '1 minute' LIMIT 60) AS recent) >= 60 THEN RETURN;
  END IF;
  INSERT INTO public.certificate_verifications (certificate_id, print_issuance_id, outcome, typed, device, city, region, visitor)
  VALUES (digital, printed, result, _typed, public.device_class(_user_agent),
    nullif(left(btrim(_city), 60), ''), nullif(left(btrim(_region), 60), ''),
    -- Counting visitors waits for the privacy policy, like the offers do.
    CASE WHEN result <> 'not_found' AND public.feature_on('scan_offers') THEN public.visitor_key(coalesce(digital, printed), _user_agent) END);
END;
$$;
-- As before, with the limit the other counters have.
CREATE OR REPLACE FUNCTION public.log_certificate_verification_cta(_token text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.certificate_verifications (certificate_id, event_type)
  SELECT c.id, 'issuer_cta_click'
  FROM public.get_certificate_verification_page(_token) AS c
  WHERE c.status = 'active' AND c.verification_cta_url IS NOT NULL
    AND (SELECT count(*) FROM (SELECT 1 FROM public.certificate_verifications AS v
      WHERE v.certificate_id = c.id AND v.verified_at > now() - interval '1 minute' LIMIT 60) AS recent) < 60;
$$;
CREATE OR REPLACE FUNCTION public.clear_old_scan_details()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE cleared integer;
BEGIN
  UPDATE public.certificate_verifications SET city = NULL, region = NULL, visitor = NULL
  WHERE id IN (SELECT v.id FROM public.certificate_verifications AS v WHERE v.verified_at < now() - interval '13 months'
    AND (v.city IS NOT NULL OR v.region IS NOT NULL OR v.visitor IS NOT NULL) LIMIT 5000);
  GET DIAGNOSTICS cleared = ROW_COUNT;
  RETURN cleared;
END;
$$;

-- Nobody writes events through the API, not even with the server key: the log_ functions do. Members could also read the place and
-- device of a single check from the table, which the reports hide for small numbers and for Free and Starter.
REVOKE ALL ON public.certificate_verifications FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT (id, certificate_id, print_issuance_id, event_type, outcome, verified_at) ON public.certificate_verifications TO authenticated;

-- 2. What the email and WhatsApp services reported. The message's own status is overwritten as it moves on; these rows are not.
CREATE TABLE public.certificate_message_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  certificate_id uuid NOT NULL REFERENCES public.certificates(id) ON DELETE CASCADE,
  message_id uuid NOT NULL, -- certificate_emails or certificate_whatsapp. Not a foreign key: messages are deleted when an account closes, events are not
  channel text NOT NULL CHECK (channel IN ('email', 'whatsapp')),
  event text NOT NULL CHECK (event IN ('delivered', 'bounced', 'opened')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, event)
);
CREATE INDEX certificate_message_events_certificate_idx ON public.certificate_message_events(certificate_id, created_at);
ALTER TABLE public.certificate_message_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.certificate_message_events FROM PUBLIC, anon, authenticated, service_role;

-- Each event is kept once for a message, however often the service repeats it. A message that was opened or reported as spam had arrived.
CREATE FUNCTION public.record_message_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE seen boolean := NEW.status = 'read' OR to_jsonb(NEW)->>'opened_at' IS NOT NULL;
BEGIN
  INSERT INTO public.certificate_message_events (organization_id, certificate_id, message_id, channel, event)
  SELECT NEW.organization_id, NEW.certificate_id, NEW.id, TG_ARGV[0], e.event FROM (VALUES
    ('delivered', seen OR NEW.status IN ('delivered', 'complained')), ('bounced', NEW.status = 'bounced'), ('opened', seen)) AS e(event, happened)
  WHERE e.happened ON CONFLICT DO NOTHING;
  RETURN NULL;
END;
$$;
-- Only the email that carries the certificate. Reminders and other notes are not a delivery.
CREATE TRIGGER record_email_event AFTER INSERT OR UPDATE OF status, opened_at ON public.certificate_emails FOR EACH ROW
WHEN (NEW.kind = 'certificate' AND (NEW.status IN ('delivered', 'complained', 'bounced') OR NEW.opened_at IS NOT NULL)) EXECUTE FUNCTION public.record_message_event('email');
CREATE TRIGGER record_whatsapp_event AFTER INSERT OR UPDATE OF status ON public.certificate_whatsapp FOR EACH ROW
WHEN (NEW.status IN ('delivered', 'read')) EXECUTE FUNCTION public.record_message_event('whatsapp');

-- Messages from before today. The time is the last one known for the message.
INSERT INTO public.certificate_message_events (organization_id, certificate_id, message_id, channel, event, created_at)
SELECT m.organization_id, m.certificate_id, m.id, m.channel, e.event, e.at FROM (
  SELECT organization_id, certificate_id, id, 'email' AS channel, status, opened_at, updated_at FROM public.certificate_emails WHERE kind = 'certificate'
  UNION ALL SELECT organization_id, certificate_id, id, 'whatsapp', status, CASE WHEN status = 'read' THEN updated_at END, updated_at FROM public.certificate_whatsapp) AS m
CROSS JOIN LATERAL (VALUES ('delivered', m.status IN ('delivered', 'complained') OR m.opened_at IS NOT NULL, least(m.opened_at, m.updated_at)),
  ('bounced', m.status = 'bounced', m.updated_at), ('opened', m.opened_at IS NOT NULL, m.opened_at)) AS e(event, happened, at)
WHERE e.happened;

-- 3. Events are only ever added.
CREATE FUNCTION public.keep_events()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_LEVEL = 'ROW' THEN
    IF TG_OP = 'DELETE' AND public.is_clearing_test() THEN RETURN OLD; END IF;
    -- The one change allowed: clear_old_scan_details, after 13 months.
    IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'certificate_verifications' AND to_jsonb(NEW) = to_jsonb(OLD) || '{"city": null, "region": null, "visitor": null}' THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'Events are only ever added. They are never changed or deleted.' USING ERRCODE = 'PT409';
END;
$$;
CREATE TRIGGER keep_check_details BEFORE UPDATE ON public.certificate_verifications FOR EACH ROW EXECUTE FUNCTION public.keep_events(); -- deleting was already refused
DO $$ DECLARE name text; BEGIN
  FOREACH name IN ARRAY ARRAY['certificate_message_events', 'scan_offer_events', 'scan_lead_changes'] LOOP
    EXECUTE format('CREATE TRIGGER keep_events BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.keep_events()', name);
    EXECUTE format('CREATE TRIGGER keep_all_events BEFORE TRUNCATE ON public.%I EXECUTE FUNCTION public.keep_events()', name);
  END LOOP;
END $$;
-- An enquiry's status and, after 24 months, its name and number can change. The enquiry itself stays.
CREATE TRIGGER keep_leads BEFORE DELETE ON public.scan_leads FOR EACH ROW EXECUTE FUNCTION public.keep_events();
CREATE TRIGGER keep_all_leads BEFORE TRUNCATE ON public.scan_leads EXECUTE FUNCTION public.keep_events();
-- Otherwise a certificate could move from one month's count to another's.
CREATE TRIGGER keep_issue_date BEFORE UPDATE OF issued_at ON public.certificates FOR EACH ROW
WHEN (OLD.status <> 'draft' AND NEW.issued_at IS DISTINCT FROM OLD.issued_at) EXECUTE FUNCTION public.keep_events();

-- 4. Every event under one name. This is a list of the rows above, not a second copy, so it cannot disagree with them.
-- Totals that cover more than one organisation must come from here: test organisations are already left out.
-- It holds no names, addresses, numbers or codes. No API role can read it.
CREATE VIEW public.analytics_events AS
SELECT e.event, e.category, e.organization_id, e.certificate_id, e.print_issuance_id, e.occurred_at FROM (
  SELECT 'issued' AS event, 'digital' AS category, c.organization_id, c.id AS certificate_id, NULL::uuid AS print_issuance_id, c.issued_at AS occurred_at
  FROM public.certificates AS c WHERE c.status <> 'draft'
  UNION ALL SELECT 'issued', 'print', i.organization_id, NULL, i.id, i.issued_at FROM public.print_issuances AS i
  UNION ALL SELECT CASE m.event WHEN 'opened' THEN 'message_opened' ELSE m.event END, m.channel, m.organization_id, m.certificate_id, NULL, m.created_at
  FROM public.certificate_message_events AS m
  UNION ALL SELECT
    CASE v.event_type WHEN 'verification' THEN 'scanned' WHEN 'certificate_view' THEN 'opened' WHEN 'certificate_download' THEN 'downloaded' WHEN 'issuer_cta_click' THEN 'issuer_link_clicked' ELSE 'shared' END,
    CASE v.event_type WHEN 'verification' THEN CASE WHEN v.typed THEN 'typed' WHEN NOT v.typed THEN 'qr_or_link' ELSE 'not_known' END
      WHEN 'linkedin' THEN 'linkedin_profile' WHEN 'share' THEN coalesce(v.platform, 'other') END,
    coalesce(c.organization_id, i.organization_id), v.certificate_id, v.print_issuance_id, v.verified_at
  FROM public.certificate_verifications AS v LEFT JOIN public.certificates AS c ON c.id = v.certificate_id LEFT JOIN public.print_issuances AS i ON i.id = v.print_issuance_id
  WHERE v.outcome IS DISTINCT FROM 'not_found'
  UNION ALL SELECT CASE f.event WHEN 'shown' THEN 'funnel_impression' ELSE 'funnel_click' END, CASE WHEN f.offer_id IS NULL THEN 'qertiva' ELSE 'issuer' END, f.organization_id, f.certificate_id, NULL, f.created_at
  FROM public.scan_offer_events AS f WHERE f.event IN ('shown', 'pressed')
  UNION ALL SELECT 'funnel_lead', CASE WHEN l.offer_id IS NULL THEN 'renewal' ELSE 'issuer' END, l.organization_id, l.certificate_id, NULL, l.created_at FROM public.scan_leads AS l
) AS e JOIN public.organizations AS o ON o.id = e.organization_id WHERE NOT o.is_test;
REVOKE ALL ON public.analytics_events FROM PUBLIC, anon, authenticated, service_role;

-- As before, without test organisations. Money is left as it is, because it has to match the payment provider.
CREATE OR REPLACE FUNCTION public.support_scoreboard(_days integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE since timestamptz := now() - make_interval(days => _days);
BEGIN
  PERFORM public.require_support();
  IF _days IS NULL OR _days NOT BETWEEN 1 AND 365 THEN RAISE EXCEPTION 'Choose 1 to 365 days' USING ERRCODE = 'PT400'; END IF;
  RETURN (
    WITH people AS (
      SELECT u.id, u.email_confirmed_at IS NOT NULL AS confirmed,
        EXISTS (SELECT 1 FROM public.organizations AS o WHERE o.owner_id = u.id AND NOT o.is_test AND (
          EXISTS (SELECT 1 FROM public.certificates AS c WHERE c.organization_id = o.id AND c.status <> 'draft')
          OR EXISTS (SELECT 1 FROM public.print_issuances AS i WHERE i.organization_id = o.id))) AS issued,
        EXISTS (SELECT 1 FROM public.organizations AS o WHERE o.owner_id = u.id AND NOT o.is_test AND (
          EXISTS (SELECT 1 FROM public.certificate_batches AS b WHERE b.organization_id = o.id AND b.total_count > 1 AND b.status = 'completed')
          OR EXISTS (SELECT 1 FROM public.print_issuances AS i WHERE i.organization_id = o.id))) AS batched,
        EXISTS (SELECT 1 FROM public.organizations AS o WHERE o.owner_id = u.id AND NOT o.is_test AND (
          EXISTS (SELECT 1 FROM public.certificates AS c JOIN public.certificate_verifications AS v ON v.certificate_id = c.id
            WHERE c.organization_id = o.id AND v.event_type = 'verification')
          OR EXISTS (SELECT 1 FROM public.print_issuances AS i JOIN public.certificate_verifications AS v ON v.print_issuance_id = i.id
            WHERE i.organization_id = o.id))) AS scanned,
        EXISTS (SELECT 1 FROM public.certificate_credit_orders AS p WHERE p.account_id = u.id AND p.paid_at IS NOT NULL) AS paid
      FROM auth.users AS u WHERE u.created_at >= since
        -- Someone who has only test organisations is not a sign-up.
        AND (NOT EXISTS (SELECT 1 FROM public.organizations AS o WHERE o.owner_id = u.id AND o.is_test)
          OR EXISTS (SELECT 1 FROM public.organizations AS o WHERE o.owner_id = u.id AND NOT o.is_test))
    ), events AS (
      SELECT count(*) FILTER (WHERE e.event = 'issued' AND e.category = 'digital') AS certificates, count(*) FILTER (WHERE e.event = 'issued' AND e.category = 'print') AS print_certificates,
        count(*) FILTER (WHERE e.event = 'scanned') AS scans, count(*) FILTER (WHERE e.event = 'opened') AS views, count(*) FILTER (WHERE e.event = 'downloaded') AS downloads, count(*) FILTER (WHERE e.event = 'shared') AS shares
      FROM public.analytics_events AS e WHERE e.occurred_at >= since
    ), mail AS (SELECT e.status FROM public.certificate_emails AS e JOIN public.organizations AS o ON o.id = e.organization_id WHERE NOT o.is_test AND e.created_at >= since)
    SELECT jsonb_build_object('days', _days, 'as_of', now(),
      'funnel', (SELECT jsonb_build_object('signed_up', count(*), 'confirmed', count(*) FILTER (WHERE confirmed),
        'issued', count(*) FILTER (WHERE issued), 'batched', count(*) FILTER (WHERE batched),
        'scanned', count(*) FILTER (WHERE scanned), 'paid', count(*) FILTER (WHERE paid)) FROM people),
      'certificates', (SELECT certificates FROM events),
      'print_certificates', (SELECT print_certificates FROM events),
      'batches', (SELECT count(*) FROM public.certificate_batches AS b JOIN public.organizations AS o ON o.id = b.organization_id WHERE NOT o.is_test AND b.status = 'completed' AND b.created_at >= since),
      'scans', (SELECT scans FROM events),
      'unknown_codes', (SELECT count(*) FROM public.certificate_verifications AS v WHERE v.outcome = 'not_found' AND v.verified_at >= since),
      'views', (SELECT views FROM events),
      'downloads', (SELECT downloads FROM events),
      'shares', (SELECT shares FROM events),
      'payments', (SELECT count(*) FROM public.certificate_credit_orders AS p WHERE p.paid_at >= since),
      'revenue_paise', (SELECT coalesce(sum(p.amount_paise), 0) FROM public.certificate_credit_orders AS p WHERE p.paid_at >= since),
      'refunded_paise', (SELECT coalesce(sum(r.amount_paise), 0) FROM public.certificate_credit_refunds AS r WHERE r.status = 'processed' AND r.finished_at >= since),
      'unpaid_checkouts', (SELECT count(*) FROM public.certificate_credit_orders AS p WHERE p.paid_at IS NULL AND p.created_at >= since),
      'emails_sent', (SELECT count(*) FROM mail WHERE status NOT IN ('queued', 'sending', 'failed')),
      'emails_delivered', (SELECT count(*) FROM mail WHERE status IN ('delivered', 'complained')),
      'emails_bounced', (SELECT count(*) FROM mail WHERE status IN ('bounced', 'suppressed')),
      'waiting_for_review', (SELECT count(*) FROM public.free_allowances AS f WHERE f.status = 'review'),
      'phone_check', (SELECT s.require_phone FROM public.product_settings AS s))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_message_event(), public.keep_events() FROM PUBLIC, anon, authenticated, service_role;
