-- A certificate can be verified for one year. Its issuer can then extend it, a year at a
-- time, for one certificate from the balance. Certificates issued before this rule get a
-- full year from today.
ALTER TABLE public.certificates
  ADD COLUMN valid_until timestamptz NOT NULL DEFAULT now() + interval '1 year',
  -- The recipient's private link. Unlike the QR code it opens the whole certificate.
  ADD COLUMN recipient_token uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;
ALTER TABLE public.print_issuances ADD COLUMN valid_until timestamptz NOT NULL DEFAULT now() + interval '1 year';
CREATE INDEX certificates_validity_idx ON public.certificates(organization_id, valid_until) WHERE status = 'active';
CREATE INDEX print_issuances_validity_idx ON public.print_issuances(organization_id, valid_until) WHERE status = 'active';

CREATE FUNCTION public.guard_certificate_validity()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.valid_until := now() + interval '1 year';
    ELSIF NEW.valid_until IS DISTINCT FROM OLD.valid_until OR NEW.recipient_token IS DISTINCT FROM OLD.recipient_token THEN
      RAISE EXCEPTION 'Extend the certificate to change its validity' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_certificate_validity BEFORE INSERT OR UPDATE OF valid_until, recipient_token ON public.certificates
FOR EACH ROW EXECUTE FUNCTION public.guard_certificate_validity();

-- Scans are now recorded for every result, for Print Desk certificates, and for codes that
-- do not exist. The code that was typed is not kept.
ALTER TABLE public.certificate_verifications
  ALTER COLUMN certificate_id DROP NOT NULL,
  ADD COLUMN print_issuance_id uuid REFERENCES public.print_issuances(id) ON DELETE CASCADE,
  ADD COLUMN outcome text CHECK (outcome IN ('valid', 'ended', 'revoked', 'expired', 'reissued', 'not_found')),
  DROP CONSTRAINT certificate_verifications_event_type_check,
  ADD CONSTRAINT certificate_verifications_event_type_check CHECK (event_type IN
    ('verification', 'issuer_cta_click', 'certificate_view', 'certificate_download', 'linkedin', 'share')),
  ADD CONSTRAINT certificate_verifications_subject_check CHECK (
    num_nonnulls(certificate_id, print_issuance_id) = CASE WHEN outcome = 'not_found' THEN 0 ELSE 1 END);
CREATE INDEX certificate_verifications_print_idx ON public.certificate_verifications(print_issuance_id, verified_at)
  WHERE print_issuance_id IS NOT NULL;
CREATE INDEX certificate_verifications_not_found_idx ON public.certificate_verifications(verified_at) WHERE outcome = 'not_found';
CREATE INDEX certificate_verifications_time_idx ON public.certificate_verifications(verified_at);

DROP FUNCTION public.get_certificate_verification_page(text);
DROP FUNCTION public.verify_certificate_by_token(text);
CREATE FUNCTION public.verify_certificate_by_token(_token text)
RETURNS TABLE (
  id uuid, serial_number text, recipient_name text, recipient_data jsonb,
  status text, issued_at timestamptz, organization_id uuid, valid_until timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.id, c.serial_number, c.recipient_name,
    coalesce((
      SELECT jsonb_object_agg(field.key, field.value)
      FROM jsonb_each(c.recipient_data) AS field
      WHERE field.key = ANY(coalesce(c.verification_fields, t.verification_fields))
        AND field.key <> 'recipient_email'
    ), '{}'::jsonb),
    CASE WHEN c.status = 'active' AND c.valid_until <= now() THEN 'ended' ELSE c.status END,
    c.issued_at, c.organization_id, c.valid_until
  FROM public.certificates AS c
  JOIN public.templates AS t ON t.id = c.template_id
  WHERE c.status <> 'draft'
    AND (c.verification_token = _token OR c.serial_number = _token)
  LIMIT 1;
$$;

CREATE FUNCTION public.get_certificate_verification_page(_token text)
RETURNS TABLE (
  id uuid, serial_number text, recipient_name text, recipient_data jsonb,
  status text, issued_at timestamptz, organization_id uuid, valid_until timestamptz,
  org_name text, org_logo_url text, verification_fields text[],
  brand_primary_color text, brand_accent_color text, verification_description text,
  verification_cta_label text, verification_cta_url text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.id, c.serial_number, c.recipient_name, c.recipient_data,
    c.status, c.issued_at, c.organization_id, c.valid_until,
    b.org_name, b.org_logo_url, b.verification_fields,
    o.brand_primary_color, o.brand_accent_color, o.verification_description,
    CASE WHEN c.status = 'active' THEN o.verification_cta_label END,
    CASE WHEN c.status = 'active' THEN o.verification_cta_url END
  FROM public.verify_certificate_by_token(_token) AS c
  CROSS JOIN LATERAL public.get_org_branding_for_certificate(c.id) AS b
  JOIN public.organizations AS o ON o.id = c.organization_id;
$$;

CREATE OR REPLACE FUNCTION public.verify_print_certificate(_token text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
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

-- Repeated calls in one minute stop being recorded, so nobody can fill the table.
CREATE OR REPLACE FUNCTION public.log_certificate_verification(_token text, _user_agent text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  digital uuid;
  printed uuid;
  result text;
BEGIN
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
  INSERT INTO public.certificate_verifications (certificate_id, print_issuance_id, outcome, user_agent)
  VALUES (digital, printed, result, left(_user_agent, 512));
END;
$$;

-- What the recipient's private link opens: the full certificate, ready to be drawn.
CREATE FUNCTION public.get_recipient_certificate(_token uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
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

CREATE FUNCTION public.log_recipient_event(_token uuid, _event text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.certificate_verifications (certificate_id, event_type)
  SELECT c.id, _event FROM public.certificates AS c
  WHERE c.recipient_token = _token AND c.status = 'active'
    AND _event IN ('certificate_view', 'certificate_download', 'linkedin', 'share')
    AND (SELECT count(*) FROM (SELECT 1 FROM public.certificate_verifications AS v
      WHERE v.certificate_id = c.id AND v.verified_at > now() - interval '1 minute' LIMIT 60) AS recent) < 60;
$$;

-- Extending opens 60 days before the end date. After it runs, the new end date is outside
-- that window, so a second click finds nothing to extend and costs nothing.
CREATE FUNCTION public.extend_validity(_kind text, _id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  organization uuid;
  ids uuid[];
BEGIN
  organization := CASE _kind
    WHEN 'certificate' THEN (SELECT organization_id FROM public.certificates WHERE id = _id)
    WHEN 'batch' THEN (SELECT organization_id FROM public.certificate_batches WHERE id = _id)
    WHEN 'print_order' THEN (SELECT organization_id FROM public.print_orders WHERE id = _id)
  END;
  IF organization IS NULL OR NOT public.is_org_admin(auth.uid(), organization) THEN
    RAISE EXCEPTION 'Certificates unavailable' USING ERRCODE = '42501';
  END IF;

  IF _kind = 'print_order' THEN
    SELECT array_agg(due.id) INTO ids FROM (
      SELECT i.id FROM public.print_issuances AS i
      WHERE i.order_id = _id AND i.status = 'active' AND i.valid_until < now() + interval '60 days'
      ORDER BY i.id FOR UPDATE
    ) AS due;
  ELSE
    SELECT array_agg(due.id) INTO ids FROM (
      SELECT c.id FROM public.certificates AS c
      WHERE CASE WHEN _kind = 'batch' THEN c.batch_id = _id ELSE c.id = _id END
        AND c.status = 'active' AND c.valid_until < now() + interval '60 days'
      ORDER BY c.id FOR UPDATE
    ) AS due;
  END IF;
  IF ids IS NULL THEN RETURN 0; END IF;

  PERFORM public.charge_certificates(organization, cardinality(ids), 'extend', _id);
  IF _kind = 'print_order' THEN
    UPDATE public.print_issuances SET valid_until = greatest(valid_until, now()) + interval '1 year' WHERE id = ANY(ids);
  ELSE
    UPDATE public.certificates SET valid_until = greatest(valid_until, now()) + interval '1 year' WHERE id = ANY(ids);
  END IF;
  RETURN cardinality(ids);
END;
$$;

CREATE FUNCTION public.list_ending_validity(_organization_id uuid)
RETURNS TABLE(kind text, id uuid, name text, quantity bigint, first_end timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT * FROM (
    SELECT 'batch'::text, b.id, b.name, count(*), min(c.valid_until)
    FROM public.certificates AS c JOIN public.certificate_batches AS b ON b.id = c.batch_id
    WHERE c.organization_id = _organization_id AND c.status = 'active' AND c.valid_until < now() + interval '60 days'
    GROUP BY b.id
    UNION ALL
    SELECT 'print_order', o.id, o.event_name, count(*), min(i.valid_until)
    FROM public.print_issuances AS i JOIN public.print_orders AS o ON o.id = i.order_id
    WHERE i.organization_id = _organization_id AND i.status = 'active' AND i.valid_until < now() + interval '60 days'
    GROUP BY o.id
  ) AS ending(kind, id, name, quantity, first_end)
  WHERE public.is_org_admin(auth.uid(), _organization_id)
  ORDER BY first_end LIMIT 50;
$$;

-- Scans, views, downloads and shares for one batch or one Print Desk order.
CREATE FUNCTION public.get_engagement(_kind text, _id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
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

REVOKE ALL ON FUNCTION public.guard_certificate_validity(), public.verify_certificate_by_token(text),
  public.get_certificate_verification_page(text), public.get_recipient_certificate(uuid), public.log_recipient_event(uuid, text),
  public.extend_validity(text, uuid), public.list_ending_validity(uuid), public.get_engagement(text, uuid)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.verify_certificate_by_token(text), public.get_certificate_verification_page(text),
  public.get_recipient_certificate(uuid), public.log_recipient_event(uuid, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.extend_validity(text, uuid), public.list_ending_validity(uuid),
  public.get_engagement(text, uuid) TO authenticated;
