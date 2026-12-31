-- What each plan includes. Free and Starter show Qertiva's name and basic counts. From Growth
-- upwards only the issuer's name shows, and the full analytics open. Everything is decided
-- here, so calling the API directly gets the same answer as the page.
CREATE TABLE public.account_plans (
  account_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  plan text NOT NULL CHECK (plan IN ('free', 'starter', 'growth', 'institute', 'enterprise')),
  set_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.account_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_plans FROM PUBLIC, anon, authenticated, service_role;

-- The largest pack the organisation's owner has bought and not had fully refunded. It stays
-- after the credits are used. Support can set another plan, for Enterprise contracts.
CREATE FUNCTION public.organization_plan(_organization_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(
    (SELECT p.plan FROM public.account_plans AS p WHERE p.account_id = o.owner_id),
    (SELECT CASE WHEN max(c.quantity) >= 2000 THEN 'institute' WHEN max(c.quantity) >= 500 THEN 'growth'
        WHEN max(c.quantity) >= 100 THEN 'starter' END
      FROM public.certificate_credit_orders AS c
      WHERE c.account_id = o.owner_id AND c.paid_at IS NOT NULL
        AND c.amount_paise > coalesce((SELECT sum(r.amount_paise) FROM public.certificate_credit_refunds AS r
          WHERE r.order_id = c.id AND r.status <> 'failed'), 0)),
    'free')
  FROM public.organizations AS o WHERE o.id = _organization_id;
$$;
CREATE FUNCTION public.has_growth_plan(_organization_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(public.organization_plan(_organization_id) IN ('growth', 'institute', 'enterprise'), false);
$$;

CREATE FUNCTION public.support_set_plan(_organization_id uuid, _plan text, _reason text, _request_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := public.require_support();
  account uuid;
BEGIN
  SELECT owner_id INTO STRICT account FROM public.organizations WHERE id = _organization_id;
  INSERT INTO public.support_actions (id, actor_id, organization_id, action, detail, reason)
  VALUES (_request_id, actor, _organization_id, 'set_plan', jsonb_build_object('plan', coalesce(_plan, 'from purchases')), _reason) ON CONFLICT (id) DO NOTHING;
  IF NOT FOUND THEN RETURN; END IF; -- the same press, sent twice
  IF _plan IS NULL THEN
    DELETE FROM public.account_plans WHERE account_id = account;
  ELSE
    INSERT INTO public.account_plans (account_id, plan) VALUES (account, _plan)
    ON CONFLICT (account_id) DO UPDATE SET plan = _plan, set_at = now();
  END IF;
END;
$$;

-- Whether a certificate carries Qertiva's name is fixed when it is issued, so a PDF drawn
-- again later matches the one already handed out. Whatever the browser sent is replaced.
CREATE FUNCTION public.mark_certificate_design()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  NEW.render_config := NEW.render_config || jsonb_build_object('showQertiva', NOT public.has_growth_plan(
    (SELECT b.organization_id FROM public.certificate_batches AS b WHERE b.id = NEW.batch_id)));
  RETURN NEW;
END;
$$;
CREATE TRIGGER mark_certificate_design BEFORE INSERT ON public.certificate_batch_designs
FOR EACH ROW EXECUTE FUNCTION public.mark_certificate_design();

-- The four functions below are as before, plus whether Qertiva's name shows on the page or email.

DROP FUNCTION public.get_certificate_verification_page(text);
CREATE FUNCTION public.get_certificate_verification_page(_token text)
 RETURNS TABLE(id uuid, serial_number text, recipient_name text, recipient_data jsonb, status text, issued_at timestamp with time zone, organization_id uuid, valid_until timestamp with time zone, org_name text, org_logo_url text, verification_fields text[], brand_primary_color text, brand_accent_color text, verification_description text, verification_cta_label text, verification_cta_url text, show_qertiva boolean)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.check_code_lookup(_token);
  RETURN QUERY SELECT c.id, c.serial_number, c.recipient_name, c.recipient_data,
    c.status, c.issued_at, c.organization_id, c.valid_until,
    b.org_name, b.org_logo_url, b.verification_fields,
    o.brand_primary_color, o.brand_accent_color, o.verification_description,
    CASE WHEN c.status = 'active' THEN o.verification_cta_label END,
    CASE WHEN c.status = 'active' THEN o.verification_cta_url END,
    NOT public.has_growth_plan(c.organization_id)
  FROM public.verify_certificate_by_token(_token) AS c
  CROSS JOIN LATERAL public.get_org_branding_for_certificate(c.id) AS b
  JOIN public.organizations AS o ON o.id = c.organization_id;
  IF NOT FOUND THEN PERFORM public.note_code_miss(); END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.find_print_certificate(_token text)
 RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('id', i.id, 'serial_number', i.serial_number,
    'recipient_name', CASE WHEN o.minimal THEN '' ELSE i.recipient_name END,
    'status', CASE WHEN i.status = 'active' AND i.valid_until <= now() THEN 'ended' ELSE i.status END,
    'issued_at', i.issued_at, 'valid_until', i.valid_until, 'organization_id', i.organization_id,
    'recipient_data', jsonb_build_object('certificate_title', o.title, 'event', o.event_name,
      'event_date', o.event_date::text) || CASE WHEN o.vendor_line THEN jsonb_build_object('printed_by', o.vendor_name) ELSE '{}'::jsonb END,
    'branding', jsonb_build_object('org_name', o.organizer, 'org_logo_url', w.logo_url),
    'show_qertiva', NOT public.has_growth_plan(i.organization_id))
  FROM public.print_issuances AS i
  JOIN public.print_orders AS o ON o.id = i.order_id
  JOIN public.organizations AS w ON w.id = i.organization_id
  WHERE i.verification_token = _token OR i.serial_number = _token
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.get_recipient_certificate(_token uuid)
 RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'serial_number', c.serial_number, 'verification_token', c.verification_token,
    'recipient_name', c.recipient_name, 'recipient_data', c.recipient_data,
    'status', CASE WHEN c.status = 'active' AND c.valid_until <= now() THEN 'ended' ELSE c.status END,
    'issued_at', c.issued_at, 'valid_until', c.valid_until,
    'org_name', b.org_name, 'org_logo_url', b.org_logo_url,
    'show_qertiva', NOT public.has_growth_plan(c.organization_id),
    'title', coalesce(nullif(btrim(d.render_config->>'templateName'), ''), t.name),
    'config', CASE WHEN c.status = 'active' THEN d.render_config END
  )
  FROM public.certificates AS c
  JOIN public.templates AS t ON t.id = c.template_id
  CROSS JOIN LATERAL public.get_org_branding_for_certificate(c.id) AS b
  LEFT JOIN public.certificate_batch_designs AS d ON d.batch_id = c.batch_id AND d.template_id = c.template_id
  WHERE c.recipient_token = _token AND c.status <> 'draft';
$$;

CREATE OR REPLACE FUNCTION public.claim_certificate_emails()
 RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE work uuid;
BEGIN
  UPDATE public.certificate_emails SET status = 'failed', detail = 'Sending was interrupted', lease_until = NULL, updated_at = now()
  WHERE status = 'sending' AND lease_until < now() AND first_tried_at < now() - interval '20 hours';

  PERFORM pg_advisory_xact_lock(hashtextextended('claim_certificate_emails', 0));
  SELECT e.group_id INTO work FROM public.certificate_emails AS e
  WHERE e.status = 'sending' AND e.lease_until < now() ORDER BY e.first_tried_at LIMIT 1;
  IF work IS NOT NULL THEN
    UPDATE public.certificate_emails SET lease_until = now() + interval '3 minutes' WHERE group_id = work AND status = 'sending';
  ELSE
    work := gen_random_uuid();
    UPDATE public.certificate_emails AS e SET status = 'sending', group_id = work, first_tried_at = now(),
      lease_until = now() + interval '3 minutes', updated_at = now()
    WHERE e.id IN (SELECT q.id FROM public.certificate_emails AS q WHERE q.status = 'queued' ORDER BY q.created_at, q.id LIMIT 100);
    IF NOT FOUND THEN RETURN NULL; END IF;
  END IF;

  RETURN (SELECT jsonb_build_object('group_id', work, 'emails', jsonb_agg(jsonb_build_object(
      'id', e.id, 'email', e.email, 'reply_to', e.reply_to, 'recipient_name', c.recipient_name,
      'recipient_token', c.recipient_token, 'code', c.serial_number, 'valid_until', c.valid_until,
      -- Fixed when the email is queued: a retry must send the provider the same words.
      'corrected', EXISTS (SELECT 1 FROM public.certificate_lifecycle_events AS l
        WHERE l.certificate_id = c.id AND l.action = 'corrected' AND l.occurred_at < e.created_at),
      'org_name', b.org_name, 'org_logo_url', b.org_logo_url, 'color', o.brand_primary_color,
      'show_qertiva', NOT public.has_growth_plan(e.organization_id)) ORDER BY e.id))
    FROM public.certificate_emails AS e
    JOIN public.certificates AS c ON c.id = e.certificate_id
    JOIN public.organizations AS o ON o.id = e.organization_id
    CROSS JOIN LATERAL public.get_org_branding_for_certificate(c.id) AS b
    WHERE e.group_id = work AND e.status = 'sending');
END;
$$;

-- As before, plus the plan.
CREATE OR REPLACE FUNCTION public.get_certificate_usage(_organization_id uuid DEFAULT NULL::uuid, _issuer text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  account uuid := auth.uid();
  issuer text := nullif(btrim(_issuer), '');
  usage record;
  paid integer;
  organization uuid := _organization_id;
BEGIN
  IF account IS NULL OR (_organization_id IS NOT NULL AND NOT public.is_org_member(account, _organization_id)) THEN
    RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501';
  END IF;
  IF _organization_id IS NOT NULL THEN
    SELECT o.owner_id, coalesce(issuer, o.name) INTO account, issuer FROM public.organizations AS o WHERE o.id = _organization_id;
  END IF;
  SELECT s.* INTO usage FROM public.free_allowance_state(account, issuer) AS s;
  IF usage.state = 'review' THEN
    INSERT INTO public.free_allowances (allowance_key) VALUES (usage.allowance_key) ON CONFLICT DO NOTHING;
    INSERT INTO public.free_allowance_accounts (account_id, allowance_key) VALUES (account, usage.allowance_key) ON CONFLICT DO NOTHING;
    UPDATE public.free_allowances AS f SET status = 'review', review_reason = usage.review_reason,
      issuer_key = coalesce(f.issuer_key, public.issuer_name_key(issuer))
    WHERE f.allowance_key = usage.allowance_key AND f.status = 'open';
  END IF;
  SELECT coalesce((SELECT a.balance FROM public.certificate_credit_accounts AS a WHERE a.account_id = account), 0) INTO paid;
  IF organization IS NULL THEN SELECT o.id INTO organization FROM public.organizations AS o WHERE o.owner_id = account ORDER BY o.created_at LIMIT 1; END IF;
  RETURN jsonb_build_object('plan', coalesce(public.organization_plan(organization), 'free'), 'state', usage.state, 'free_limit', usage.yearly_limit, 'free_used', usage.used,
    'free_left', usage.remaining, 'resets_at', usage.resets_at, 'paid_left', paid, 'available', paid + usage.remaining);
END;
$$;

CREATE OR REPLACE FUNCTION public.support_organization(_organization_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.require_support();
  RETURN (SELECT jsonb_build_object(
    'id', o.id, 'name', o.name, 'created_at', o.created_at,
    'owner', jsonb_build_object('email', u.email, 'confirmed', u.email_confirmed_at IS NOT NULL, 'last_sign_in_at', u.last_sign_in_at),
    'usage', (SELECT to_jsonb(s) FROM public.free_allowance_state(o.owner_id, o.name) AS s),
    'plan', public.organization_plan(o.id),
    'plan_set', EXISTS (SELECT 1 FROM public.account_plans AS p WHERE p.account_id = o.owner_id),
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

-- Free and Starter get the two basic counts: issued and scans.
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
    'scans', (SELECT count(*) FROM events WHERE event_type = 'verification')) || CASE WHEN public.has_growth_plan(s.organization_id) THEN jsonb_build_object(
    'certificates_scanned', (SELECT count(DISTINCT id) FROM events WHERE event_type = 'verification'),
    'views', (SELECT count(*) FROM events WHERE event_type = 'certificate_view'),
    'downloads', (SELECT count(*) FROM events WHERE event_type = 'certificate_download'),
    'shares', (SELECT count(*) FROM events WHERE event_type IN ('linkedin', 'share'))) ELSE '{}'::jsonb END
  FROM subject AS s WHERE public.is_org_member(auth.uid(), s.organization_id);
$$;

CREATE FUNCTION public.require_growth_plan(_organization_id uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.has_growth_plan(_organization_id) THEN
    RAISE EXCEPTION 'Full analytics come with the Growth plan. Buy a Growth pack to open them.' USING ERRCODE = 'PT403';
  END IF;
END;
$$;

-- As before, for Growth upwards, with days that start at midnight in India.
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
        (v.verified_at AT TIME ZONE 'Asia/Kolkata')::date AS day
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

-- One month of activity, batch by batch. The page shows it and saves it as a spreadsheet.
CREATE FUNCTION public.get_monthly_report(_organization_id uuid, _month date)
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
      WHERE e.organization_id = _organization_id AND e.created_at >= starts AND e.created_at < ends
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

-- The same rule for someone who reads the table instead of calling the functions.
ALTER POLICY "Members can view verification logs" ON public.certificate_verifications USING (EXISTS (
  SELECT 1 FROM public.certificates AS c WHERE c.id = certificate_verifications.certificate_id
    AND public.is_org_member(auth.uid(), c.organization_id)
    AND (certificate_verifications.event_type = 'verification' OR public.has_growth_plan(c.organization_id))
));

-- Free accounts can have a yearly email limit. It stays off until free_yearly_emails is set.
ALTER TABLE public.product_settings ADD COLUMN free_yearly_emails integer CHECK (free_yearly_emails >= 0);
CREATE FUNCTION public.limit_free_emails()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  cap integer := (SELECT free_yearly_emails FROM public.product_settings);
  sender record;
  sent integer;
BEGIN
  IF cap IS NULL THEN RETURN NULL; END IF;
  FOR sender IN SELECT DISTINCT o.owner_id, o.name FROM new_rows AS n JOIN public.organizations AS o ON o.id = n.organization_id
    WHERE public.organization_plan(o.id) = 'free'
  LOOP
    SELECT count(*) INTO sent FROM public.certificate_emails AS e JOIN public.organizations AS o ON o.id = e.organization_id
    WHERE o.owner_id = sender.owner_id AND e.status <> 'failed' AND e.created_at >=
      coalesce((SELECT s.resets_at FROM public.free_allowance_state(sender.owner_id, sender.name) AS s), now()) - interval '1 year';
    IF sent > cap THEN
      RAISE EXCEPTION 'The Free plan includes % emails a year and this would make %. Nothing was sent. Buy a pack to send more.', cap, sent USING ERRCODE = 'PT403';
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;
CREATE TRIGGER limit_free_emails AFTER INSERT ON public.certificate_emails
REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.limit_free_emails();

CREATE FUNCTION public.refuse_free_whatsapp()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF public.organization_plan(NEW.organization_id) = 'free' THEN
    RAISE EXCEPTION 'WhatsApp delivery is a paid add-on. Buy a pack to use it.' USING ERRCODE = 'PT403';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER refuse_free_whatsapp BEFORE INSERT ON public.certificate_whatsapp
FOR EACH ROW EXECUTE FUNCTION public.refuse_free_whatsapp();

REVOKE ALL ON FUNCTION public.organization_plan(uuid), public.has_growth_plan(uuid), public.require_growth_plan(uuid),
  public.support_set_plan(uuid, text, text, uuid), public.mark_certificate_design(), public.get_certificate_verification_page(text),
  public.get_monthly_report(uuid, date), public.limit_free_emails(), public.refuse_free_whatsapp()
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_certificate_verification_page(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.support_set_plan(uuid, text, text, uuid), public.get_monthly_report(uuid, date),
  public.has_growth_plan(uuid) TO authenticated; -- the policy above runs has_growth_plan as the signed-in person
