-- Find an organisation by its name, owner's email, certificate code, or payment ID.
CREATE FUNCTION public.support_search(_query text)
RETURNS TABLE(organization_id uuid, name text, owner_email text, matched text, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE q text := btrim(_query);
BEGIN
  PERFORM public.require_support();
  IF char_length(q) < 3 THEN RAISE EXCEPTION 'Enter at least 3 characters' USING ERRCODE = 'PT400'; END IF;
  RETURN QUERY
    WITH hits AS (
      SELECT c.organization_id AS id, 'Certificate ' || c.serial_number AS matched FROM public.certificates AS c
      WHERE c.serial_number = upper(q) OR c.verification_token = q
      UNION ALL SELECT i.organization_id, 'Printed certificate ' || i.serial_number FROM public.print_issuances AS i
      WHERE i.serial_number = upper(q) OR i.verification_token = lower(q)
      UNION ALL SELECT o.id, 'Payment ' || coalesce(p.provider_payment_id, p.provider_order_id) FROM public.certificate_credit_orders AS p
      JOIN public.organizations AS o ON o.owner_id = p.account_id WHERE q IN (p.provider_payment_id, p.provider_order_id)
      UNION ALL SELECT o.id, 'Owner email' FROM public.organizations AS o JOIN auth.users AS u ON u.id = o.owner_id
      WHERE strpos(lower(u.email), lower(q)) > 0
      UNION ALL SELECT o.id, 'Name' FROM public.organizations AS o WHERE strpos(lower(o.name), lower(q)) > 0
    )
    SELECT DISTINCT ON (o.created_at, o.id) o.id, o.name, u.email::text, h.matched, o.created_at
    FROM hits AS h JOIN public.organizations AS o ON o.id = h.id LEFT JOIN auth.users AS u ON u.id = o.owner_id
    ORDER BY o.created_at DESC, o.id LIMIT 25;
END;
$$;

CREATE FUNCTION public.support_organization(_organization_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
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

-- One certificate with its history and emails. Print Desk codes are found too.
CREATE FUNCTION public.support_certificate(_code text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE q text := btrim(_code);
BEGIN
  PERFORM public.require_support();
  RETURN coalesce((SELECT jsonb_build_object('kind', 'certificate', 'id', c.id, 'organization_id', c.organization_id, 'batch_id', c.batch_id,
      'serial_number', c.serial_number, 'verification_token', c.verification_token, 'recipient_name', c.recipient_name,
      'recipient_email', c.recipient_email, 'status', c.status, 'issued_at', c.issued_at, 'valid_until', c.valid_until,
      'scans', (SELECT count(*) FROM public.certificate_verifications AS v WHERE v.certificate_id = c.id AND v.event_type = 'verification'),
      'emails', coalesce((SELECT jsonb_agg(jsonb_build_object('id', e.id, 'email', e.email, 'status', e.status, 'detail', e.detail, 'created_at', e.created_at)
        ORDER BY e.created_at DESC) FROM public.certificate_emails AS e WHERE e.certificate_id = c.id), '[]'::jsonb),
      'history', coalesce((SELECT jsonb_agg(jsonb_build_object('id', h.id, 'action', h.action, 'reason', h.reason, 'occurred_at', h.occurred_at,
        'replacement', h.replacement_serial) ORDER BY h.occurred_at DESC) FROM public.certificate_lifecycle_events AS h WHERE h.certificate_id = c.id), '[]'::jsonb))
    FROM public.certificates AS c WHERE c.serial_number = upper(q) OR c.verification_token = q LIMIT 1),
    (SELECT jsonb_build_object('kind', 'print', 'id', i.id, 'organization_id', i.organization_id, 'serial_number', i.serial_number,
      'verification_token', i.verification_token, 'recipient_name', i.recipient_name, 'status', i.status, 'issued_at', i.issued_at,
      'valid_until', i.valid_until, 'emails', '[]'::jsonb, 'history', '[]'::jsonb,
      'scans', (SELECT count(*) FROM public.certificate_verifications AS v WHERE v.print_issuance_id = i.id))
    FROM public.print_issuances AS i WHERE i.serial_number = upper(q) OR i.verification_token = lower(q) LIMIT 1));
END;
$$;

-- Give or take back free certificates (this year only) or bought credits.
CREATE FUNCTION public.support_adjust(_organization_id uuid, _kind text, _change integer, _reason text, _request_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := public.require_support();
  account uuid;
  allowance record;
BEGIN
  IF _kind NOT IN ('free', 'paid') OR _change IS NULL OR _change = 0 OR abs(_change) > 10000 THEN
    RAISE EXCEPTION 'Choose a change of up to 10,000' USING ERRCODE = 'PT400';
  END IF;
  SELECT owner_id INTO STRICT account FROM public.organizations WHERE id = _organization_id;
  INSERT INTO public.support_actions (id, actor_id, organization_id, action, detail, reason)
  VALUES (_request_id, actor, _organization_id, 'adjust_' || _kind, jsonb_build_object('change', _change), _reason) ON CONFLICT (id) DO NOTHING;
  IF NOT FOUND THEN RETURN; END IF; -- the same press, sent twice

  IF _kind = 'paid' THEN
    INSERT INTO public.certificate_credit_accounts (account_id) VALUES (account) ON CONFLICT DO NOTHING;
    UPDATE public.certificate_credit_accounts SET balance = balance + _change WHERE account_id = account AND balance + _change >= 0;
    IF NOT FOUND THEN RAISE EXCEPTION 'The balance cannot go below zero' USING ERRCODE = 'PT409'; END IF;
    INSERT INTO public.certificate_credit_entries (account_id, organization_id, reason, paid_change, reference_id)
    VALUES (account, _organization_id, 'support', _change, _request_id);
  ELSE
    SELECT s.* INTO allowance FROM public.free_allowance_state(account) AS s;
    IF allowance.allowance_key IS NULL THEN RAISE EXCEPTION 'This account has no email address' USING ERRCODE = 'PT409'; END IF;
    INSERT INTO public.free_allowances (allowance_key) VALUES (allowance.allowance_key) ON CONFLICT DO NOTHING;
    INSERT INTO public.free_allowance_accounts (account_id, allowance_key) VALUES (account, allowance.allowance_key) ON CONFLICT DO NOTHING;
    PERFORM 1 FROM public.free_allowances AS f WHERE f.allowance_key = allowance.allowance_key FOR UPDATE;
    SELECT s.* INTO allowance FROM public.free_allowance_state(account) AS s;
    -- Bring the row into the current year first, so last year's use and extras do not count.
    UPDATE public.free_allowances AS f SET used = allowance.used,
      extra = _change + CASE WHEN y.years > f.year_number THEN 0 ELSE f.extra END, year_number = greatest(f.year_number, y.years)
    FROM (SELECT extract(year FROM age(now(), started_at))::integer AS years FROM public.free_allowances
      WHERE free_allowances.allowance_key = allowance.allowance_key) AS y
    WHERE f.allowance_key = allowance.allowance_key;
    INSERT INTO public.certificate_credit_entries (account_id, organization_id, allowance_key, reason, free_change, reference_id)
    VALUES (account, _organization_id, allowance.allowance_key, 'support', _change, _request_id);
  END IF;
END;
$$;

CREATE FUNCTION public.support_review_queue()
RETURNS TABLE(organization_id uuid, name text, owner_email text, status text, review_reason text, used integer, started_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.require_support();
  RETURN QUERY SELECT DISTINCT ON (f.started_at, f.allowance_key) o.id, coalesce(f.issuer_key, o.name), u.email::text, f.status, f.review_reason, f.used, f.started_at
    FROM public.free_allowances AS f
    JOIN public.free_allowance_accounts AS l ON l.allowance_key = f.allowance_key
    JOIN auth.users AS u ON u.id = l.account_id
    JOIN public.organizations AS o ON o.owner_id = l.account_id
    WHERE f.status IN ('review', 'held') ORDER BY f.started_at, f.allowance_key, o.created_at LIMIT 100;
END;
$$;

CREATE FUNCTION public.support_set_review(_organization_id uuid, _status text, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := public.require_support();
  account uuid;
  key text;
BEGIN
  IF _status NOT IN ('cleared', 'held') THEN RAISE EXCEPTION 'Choose clear or hold' USING ERRCODE = 'PT400'; END IF;
  SELECT owner_id INTO STRICT account FROM public.organizations WHERE id = _organization_id;
  SELECT s.allowance_key INTO key FROM public.free_allowance_state(account) AS s;
  INSERT INTO public.free_allowances (allowance_key) VALUES (key) ON CONFLICT DO NOTHING;
  INSERT INTO public.free_allowance_accounts (account_id, allowance_key) VALUES (account, key) ON CONFLICT DO NOTHING;
  UPDATE public.free_allowances SET status = _status, review_reason = CASE WHEN _status = 'held' THEN coalesce(review_reason, 'support') END
  WHERE allowance_key = key;
  INSERT INTO public.support_actions (actor_id, organization_id, action, detail, reason)
  VALUES (actor, _organization_id, 'review_' || _status, '{}'::jsonb, _reason);
END;
$$;

-- Revoke, expire or reissue for a customer. The certificate's own history shows the staff member.
CREATE FUNCTION public.support_manage_certificate(_certificate_id uuid, _action text, _reason text, _request_id uuid, _recipient_name text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := public.require_support();
  organization uuid;
BEGIN
  SELECT organization_id INTO STRICT organization FROM public.certificates WHERE id = _certificate_id;
  PERFORM set_config('qertiva.support_organization', organization::text, true);
  PERFORM public.manage_certificate_lifecycle(_certificate_id, _action, _reason, _request_id, NULL, _recipient_name);
  PERFORM set_config('qertiva.support_organization', '', true);
  INSERT INTO public.support_actions (id, actor_id, organization_id, action, detail, reason)
  VALUES (_request_id, actor, organization, 'certificate_' || _action, jsonb_build_object('certificate_id', _certificate_id), _reason)
  ON CONFLICT (id) DO NOTHING;
  RETURN _request_id;
END;
$$;

CREATE FUNCTION public.support_set_phone_check(_on boolean, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := public.require_support();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.support_staff WHERE user_id = actor AND role = 'admin') THEN
    RAISE EXCEPTION 'Only a support admin can change this' USING ERRCODE = '42501';
  END IF;
  UPDATE public.product_settings SET require_phone = _on;
  INSERT INTO public.support_actions (actor_id, action, detail, reason) VALUES (actor, 'phone_check', jsonb_build_object('on', _on), _reason);
END;
$$;

-- Numbers for the scoreboard. The funnel follows the people who signed up in the period.
CREATE FUNCTION public.support_scoreboard(_days integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE since timestamptz := now() - make_interval(days => _days);
BEGIN
  PERFORM public.require_support();
  IF _days IS NULL OR _days NOT BETWEEN 1 AND 365 THEN RAISE EXCEPTION 'Choose 1 to 365 days' USING ERRCODE = 'PT400'; END IF;
  RETURN (
    WITH people AS (
      SELECT u.id, u.email_confirmed_at IS NOT NULL AS confirmed,
        EXISTS (SELECT 1 FROM public.organizations AS o WHERE o.owner_id = u.id AND (
          EXISTS (SELECT 1 FROM public.certificates AS c WHERE c.organization_id = o.id AND c.status <> 'draft')
          OR EXISTS (SELECT 1 FROM public.print_issuances AS i WHERE i.organization_id = o.id))) AS issued,
        EXISTS (SELECT 1 FROM public.organizations AS o WHERE o.owner_id = u.id AND (
          EXISTS (SELECT 1 FROM public.certificate_batches AS b WHERE b.organization_id = o.id AND b.total_count > 1 AND b.status = 'completed')
          OR EXISTS (SELECT 1 FROM public.print_issuances AS i WHERE i.organization_id = o.id))) AS batched,
        EXISTS (SELECT 1 FROM public.organizations AS o WHERE o.owner_id = u.id AND (
          EXISTS (SELECT 1 FROM public.certificates AS c JOIN public.certificate_verifications AS v ON v.certificate_id = c.id
            WHERE c.organization_id = o.id AND v.event_type = 'verification')
          OR EXISTS (SELECT 1 FROM public.print_issuances AS i JOIN public.certificate_verifications AS v ON v.print_issuance_id = i.id
            WHERE i.organization_id = o.id))) AS scanned,
        EXISTS (SELECT 1 FROM public.certificate_credit_orders AS p WHERE p.account_id = u.id AND p.paid_at IS NOT NULL) AS paid
      FROM auth.users AS u WHERE u.created_at >= since
    ), scans AS (
      SELECT v.outcome, v.event_type FROM public.certificate_verifications AS v WHERE v.verified_at >= since
    ), mail AS (SELECT e.status FROM public.certificate_emails AS e WHERE e.created_at >= since)
    SELECT jsonb_build_object('days', _days, 'as_of', now(),
      'funnel', (SELECT jsonb_build_object('signed_up', count(*), 'confirmed', count(*) FILTER (WHERE confirmed),
        'issued', count(*) FILTER (WHERE issued), 'batched', count(*) FILTER (WHERE batched),
        'scanned', count(*) FILTER (WHERE scanned), 'paid', count(*) FILTER (WHERE paid)) FROM people),
      'certificates', (SELECT count(*) FROM public.certificates AS c WHERE c.status <> 'draft' AND c.created_at >= since),
      'print_certificates', (SELECT count(*) FROM public.print_issuances AS i WHERE i.issued_at >= since),
      'batches', (SELECT count(*) FROM public.certificate_batches AS b WHERE b.status = 'completed' AND b.created_at >= since),
      'scans', (SELECT count(*) FROM scans WHERE event_type = 'verification' AND outcome IS DISTINCT FROM 'not_found'),
      'unknown_codes', (SELECT count(*) FROM scans WHERE outcome = 'not_found'),
      'views', (SELECT count(*) FROM scans WHERE event_type = 'certificate_view'),
      'downloads', (SELECT count(*) FROM scans WHERE event_type = 'certificate_download'),
      'shares', (SELECT count(*) FROM scans WHERE event_type IN ('linkedin', 'share')),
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

REVOKE ALL ON FUNCTION public.support_search(text), public.support_organization(uuid), public.support_certificate(text),
  public.support_adjust(uuid, text, integer, text, uuid), public.support_review_queue(), public.support_set_review(uuid, text, text),
  public.support_manage_certificate(uuid, text, text, uuid, text), public.support_set_phone_check(boolean, text), public.support_scoreboard(integer)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.support_search(text), public.support_organization(uuid), public.support_certificate(text),
  public.support_adjust(uuid, text, integer, text, uuid), public.support_review_queue(), public.support_set_review(uuid, text, text),
  public.support_manage_certificate(uuid, text, text, uuid, text), public.support_set_phone_check(boolean, text), public.support_scoreboard(integer)
TO authenticated;
