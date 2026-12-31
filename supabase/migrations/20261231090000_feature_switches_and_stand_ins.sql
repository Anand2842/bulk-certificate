-- Features that are built but not announced yet. Each one is off until support turns it on, and
-- the database functions check the switch themselves, so a page cannot get round it.
CREATE TABLE public.feature_switches (
  name text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  what text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.feature_switches (name, what) VALUES
  ('identity_check', 'Refuse a name correction that turns the certificate into someone else''s'),
  ('scan_offers', 'Issuers can show their next course on the verification page and collect enquiries'),
  ('scan_offer_prices', 'Scan offers are limited by plan and sold for a period. Needs the approved prices'),
  ('scan_offer_trial', 'Thirty days of Growth scan offers for a new organisation'),
  ('email_automations', 'Reminders to recipients, and the monthly report by email'),
  ('email_senders', 'Growth and above can send from their own domain'),
  ('end_date_reminders', 'Reminders before a certificate''s end date'),
  ('export_links', 'Download links that end, with an optional password'),
  ('extra_pages', 'Marksheets, letters and other pages behind the certificate'),
  ('connections', 'Webhooks, the API and sending enquiries to a CRM'),
  ('comparisons', 'Compare batches, courses and branches, and other institutes above a minimum number'),
  ('alerts', 'Emails about unusual scans, new enquiries, end dates and delivery problems');
ALTER TABLE public.feature_switches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.feature_switches FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.feature_on(_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT f.enabled FROM public.feature_switches AS f WHERE f.name = _name), false);
$$;
CREATE FUNCTION public.require_feature(_name text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.feature_on(_name) THEN RAISE EXCEPTION 'This is not available yet' USING ERRCODE = 'PT403'; END IF;
END;
$$;
CREATE FUNCTION public.get_features()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_object_agg(f.name, f.enabled) FROM public.feature_switches AS f;
$$;
CREATE FUNCTION public.support_set_feature(_name text, _on boolean, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := public.require_support();
BEGIN
  UPDATE public.feature_switches SET enabled = _on, changed_at = now() WHERE name = _name;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown feature' USING ERRCODE = 'PT404'; END IF;
  INSERT INTO public.support_actions (actor_id, action, detail, reason)
  VALUES (actor, 'set_feature', jsonb_build_object('feature', _name, 'on', _on), _reason);
END;
$$;

-- An organisation made for testing. It is left out of every total that covers more than one organisation.
ALTER TABLE public.organizations ADD COLUMN is_test boolean NOT NULL DEFAULT false;
CREATE FUNCTION public.support_set_test_organization(_organization_id uuid, _on boolean, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := public.require_support();
BEGIN
  UPDATE public.organizations SET is_test = _on WHERE id = _organization_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Organisation unavailable' USING ERRCODE = 'PT404'; END IF;
  INSERT INTO public.support_actions (actor_id, organization_id, action, detail, reason)
  VALUES (actor, _organization_id, 'set_test_organization', jsonb_build_object('on', _on), _reason);
END;
$$;
CREATE FUNCTION public.guard_test_organization()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') AND NEW.is_test IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.is_test ELSE false END) THEN
    RAISE EXCEPTION 'Only support can mark a test organisation' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_test_organization BEFORE INSERT OR UPDATE ON public.organizations
FOR EACH ROW EXECUTE FUNCTION public.guard_test_organization();

-- The language an issuer writes to its recipients in. Each certificate keeps the one it was issued with.
-- The pages and emails use it only after a native speaker has signed that language off.
ALTER TABLE public.organizations ADD COLUMN language text CHECK (language IN ('en', 'hi', 'mr', 'ta', 'te', 'kn', 'ml'));
ALTER TABLE public.certificates ADD COLUMN language text CHECK (language IN ('en', 'hi', 'mr', 'ta', 'te', 'kn', 'ml'));
CREATE FUNCTION public.set_certificate_language()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  NEW.language := coalesce(NEW.language, (SELECT o.language FROM public.organizations AS o WHERE o.id = NEW.organization_id));
  RETURN NEW;
END;
$$;
CREATE TRIGGER set_certificate_language BEFORE INSERT ON public.certificates FOR EACH ROW EXECUTE FUNCTION public.set_certificate_language();

-- As before, plus the language.
DROP FUNCTION public.get_certificate_verification_page(text);
CREATE FUNCTION public.get_certificate_verification_page(_token text)
RETURNS TABLE(id uuid, serial_number text, recipient_name text, recipient_data jsonb, status text, issued_at timestamptz, organization_id uuid, valid_until timestamptz,
  org_name text, org_logo_url text, verification_fields text[], brand_primary_color text, brand_accent_color text, verification_description text,
  verification_cta_label text, verification_cta_url text, show_qertiva boolean, language text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.check_code_lookup(_token);
  RETURN QUERY SELECT c.id, c.serial_number, c.recipient_name, c.recipient_data,
    c.status, c.issued_at, c.organization_id, c.valid_until,
    b.org_name, b.org_logo_url, b.verification_fields,
    o.brand_primary_color, o.brand_accent_color, o.verification_description,
    CASE WHEN c.status = 'active' THEN o.verification_cta_label END,
    CASE WHEN c.status = 'active' THEN o.verification_cta_url END,
    NOT public.has_growth_plan(c.organization_id),
    (SELECT x.language FROM public.certificates AS x WHERE x.id = c.id)
  FROM public.verify_certificate_by_token(_token) AS c
  CROSS JOIN LATERAL public.get_org_branding_for_certificate(c.id) AS b
  JOIN public.organizations AS o ON o.id = c.organization_id;
  IF NOT FOUND THEN PERFORM public.note_code_miss(); END IF;
END;
$$;
CREATE OR REPLACE FUNCTION public.get_recipient_certificate(_token uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'serial_number', c.serial_number, 'verification_token', c.verification_token,
    'recipient_name', c.recipient_name, 'recipient_data', c.recipient_data,
    'status', CASE WHEN c.status = 'active' AND c.valid_until <= now() THEN 'ended' ELSE c.status END,
    'issued_at', c.issued_at, 'valid_until', c.valid_until,
    'org_name', b.org_name, 'org_logo_url', b.org_logo_url,
    'show_qertiva', NOT public.has_growth_plan(c.organization_id), 'language', c.language,
    'title', coalesce(nullif(btrim(d.render_config->>'templateName'), ''), t.name),
    'config', CASE WHEN c.status = 'active' THEN d.render_config END
  )
  FROM public.certificates AS c
  JOIN public.templates AS t ON t.id = c.template_id
  CROSS JOIN LATERAL public.get_org_branding_for_certificate(c.id) AS b
  LEFT JOIN public.certificate_batch_designs AS d ON d.batch_id = c.batch_id AND d.template_id = c.template_id
  WHERE c.recipient_token = _token AND c.status <> 'draft';
$$;

CREATE OR REPLACE FUNCTION public.claim_certificate_whatsapp()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE work uuid := gen_random_uuid();
BEGIN
  UPDATE public.certificate_whatsapp SET status = 'unconfirmed', detail = 'Sending was interrupted', lease_until = NULL, updated_at = now()
  WHERE status = 'sending' AND lease_until < now();

  PERFORM pg_advisory_xact_lock(hashtextextended('claim_certificate_whatsapp', 0));
  -- Someone may have replied STOP, or a certificate may have been revoked, since it was queued.
  UPDATE public.certificate_whatsapp AS m SET status = 'failed', updated_at = now(),
    detail = CASE WHEN c.status = 'active' THEN 'This person asked not to be messaged' ELSE 'The certificate is no longer valid' END
  FROM public.certificates AS c
  WHERE m.status = 'queued' AND c.id = m.certificate_id
    AND (c.status <> 'active' OR EXISTS (SELECT 1 FROM public.whatsapp_opt_outs AS s WHERE s.phone = m.phone));

  UPDATE public.certificate_whatsapp SET status = 'sending', group_id = work,
    lease_until = now() + interval '3 minutes', updated_at = now()
  WHERE id IN (SELECT q.id FROM public.certificate_whatsapp AS q WHERE q.status = 'queued' ORDER BY q.created_at, q.id LIMIT 20);
  IF NOT FOUND THEN RETURN NULL; END IF;

  RETURN (SELECT jsonb_build_object('group_id', work, 'messages', jsonb_agg(jsonb_build_object(
      'id', m.id, 'phone', m.phone, 'recipient_name', c.recipient_name,
      'recipient_token', c.recipient_token, 'code', c.serial_number, 'org_name', b.org_name, 'language', c.language) ORDER BY m.created_at, m.id))
    FROM public.certificate_whatsapp AS m
    JOIN public.certificates AS c ON c.id = m.certificate_id
    CROSS JOIN LATERAL public.get_org_branding_for_certificate(c.id) AS b
    WHERE m.group_id = work AND m.status = 'sending');
END;
$$;

-- What the email, WhatsApp and webhook stand-ins "sent", and what the payment stand-in "took".
-- Used only when a function's mode is set to test. See BLOCKERS.md.
CREATE TABLE public.test_messages (
  id text PRIMARY KEY,
  channel text NOT NULL CHECK (channel IN ('email', 'whatsapp', 'webhook')),
  recipient text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.test_payments (
  id text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('order', 'payment', 'refund')),
  parent_id text,
  entity jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX test_payments_parent_idx ON public.test_payments(parent_id);
ALTER TABLE public.test_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.test_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.test_messages, public.test_payments FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.test_messages, public.test_payments TO service_role;

CREATE FUNCTION public.support_test_messages()
RETURNS SETOF public.test_messages LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.require_support();
  RETURN QUERY SELECT * FROM public.test_messages ORDER BY created_at DESC LIMIT 100;
END;
$$;

REVOKE ALL ON FUNCTION public.feature_on(text), public.require_feature(text), public.get_features(),
  public.support_set_feature(text, boolean, text), public.support_set_test_organization(uuid, boolean, text),
  public.guard_test_organization(), public.support_test_messages(), public.set_certificate_language(),
  public.get_certificate_verification_page(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_features(), public.get_certificate_verification_page(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.support_set_feature(text, boolean, text),
  public.support_set_test_organization(uuid, boolean, text), public.support_test_messages() TO authenticated;
