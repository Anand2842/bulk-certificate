-- An issuer's own offer is an add-on. Each plan buys only its own price: Starter, Growth or Institute. Free has none.
-- While prices are off nothing can be bought, so only Growth and above have offers. Enterprise has them in its quote.
CREATE OR REPLACE FUNCTION public.scan_offer_limit(_organization_id uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN NOT public.feature_on('scan_offers') OR (SELECT o.offers_blocked_at IS NOT NULL FROM public.organizations AS o WHERE o.id = _organization_id) THEN 0
    ELSE coalesce((SELECT max(CASE l.level WHEN 'starter' THEN 1 WHEN 'growth' THEN 3 WHEN 'institute' THEN 1000 WHEN 'enterprise' THEN 1000 ELSE 0 END)
      FROM (SELECT p.plan AS level FROM public.organization_plan(_organization_id) AS p(plan) WHERE p.plan = 'enterprise' OR (p.plan IN ('growth', 'institute') AND NOT public.feature_on('scan_offer_prices'))
        UNION ALL SELECT p.level FROM public.scan_offer_periods AS p WHERE p.organization_id = _organization_id AND now() >= p.starts_at AND now() < p.ends_at) AS l), 0) END;
$$;

-- The trial belongs to Growth.
CREATE OR REPLACE FUNCTION public.start_offer_trial(_organization_id uuid)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE until timestamptz;
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.require_feature('scan_offers'); PERFORM public.require_feature('scan_offer_trial');
  IF public.organization_plan(_organization_id) <> 'growth' THEN RAISE EXCEPTION 'The free trial comes with the Growth plan' USING ERRCODE = 'PT403'; END IF;
  INSERT INTO public.scan_offer_periods (organization_id, source, level, ends_at) VALUES (_organization_id, 'trial', 'growth', now() + interval '30 days')
  ON CONFLICT DO NOTHING RETURNING ends_at INTO until;
  IF until IS NULL THEN RAISE EXCEPTION 'The free trial has already been used' USING ERRCODE = 'PT409'; END IF;
  RETURN until;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_scan_offer_order(_organization_id uuid, _level text, _days integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  price integer;
  made public.scan_offer_orders;
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.require_feature('scan_offers'); PERFORM public.require_feature('scan_offer_prices');
  SELECT p.amount_paise INTO price FROM public.scan_offer_prices AS p WHERE p.level = _level AND p.days = _days;
  IF price IS NULL THEN RAISE EXCEPTION 'Choose one of the listed periods' USING ERRCODE = 'PT400'; END IF;
  IF public.organization_plan(_organization_id) <> _level THEN RAISE EXCEPTION 'This price is for another plan' USING ERRCODE = 'PT403'; END IF;
  INSERT INTO public.scan_offer_orders (organization_id, account_id, level, days, amount_paise) VALUES (_organization_id, auth.uid(), _level, _days, price) RETURNING * INTO made;
  RETURN jsonb_build_object('id', made.id, 'amount_paise', made.amount_paise);
END;
$$;

-- As before, with only this plan's prices, and the trial only where it can be started.
CREATE OR REPLACE FUNCTION public.list_scan_offers(_organization_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('limit', public.scan_offer_limit(_organization_id), 'plan', w.plan, 'review', public.offer_needs_review(_organization_id),
    'blocked', w.offers_blocked_at IS NOT NULL, 'hide_introduction', w.hide_introduction,
    'trial', w.plan = 'growth' AND public.feature_on('scan_offer_trial') AND NOT EXISTS (SELECT 1 FROM public.scan_offer_periods AS p WHERE p.organization_id = w.id AND p.source = 'trial'),
    'period', (SELECT jsonb_build_object('source', p.source, 'level', p.level, 'ends_at', p.ends_at) FROM public.scan_offer_periods AS p WHERE p.organization_id = w.id AND p.ends_at > now() ORDER BY p.ends_at DESC LIMIT 1),
    'prices', CASE WHEN public.feature_on('scan_offer_prices') THEN (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.amount_paise) FROM public.scan_offer_prices AS p WHERE p.level = w.plan) END,
    'courses', (SELECT coalesce(jsonb_agg(DISTINCT public.certificate_course(c.recipient_data)) FILTER (WHERE public.certificate_course(c.recipient_data) IS NOT NULL), '[]'::jsonb) FROM public.certificates AS c WHERE c.organization_id = w.id AND c.status <> 'draft'),
    'offers', coalesce((SELECT jsonb_agg((to_jsonb(o) - 'organization_id') || jsonb_build_object(
        'shown', (SELECT count(*) FROM public.scan_offer_events AS e WHERE e.offer_id = o.id AND e.event = 'shown'),
        'pressed', (SELECT count(*) FROM public.scan_offer_events AS e WHERE e.offer_id = o.id AND e.event = 'pressed'),
        'leads', (SELECT count(*) FROM public.scan_leads AS l WHERE l.offer_id = o.id)) ORDER BY o.created_at DESC) FROM public.scan_offers AS o WHERE o.organization_id = w.id), '[]'::jsonb))
  FROM (SELECT o.*, public.organization_plan(o.id) AS plan FROM public.organizations AS o WHERE o.id = _organization_id) AS w WHERE public.is_org_admin(auth.uid(), w.id);
$$;
