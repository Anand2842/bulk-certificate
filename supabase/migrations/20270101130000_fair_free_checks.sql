-- The 100 free certificates a year stay as they are. This changes who gets checked for signing up twice:
--   * colleagues at one institute no longer flag it by signing up from the same office
--   * names such as "Test" or "My Institute" no longer make two institutes look like one
--   * every name an account has issued under is remembered, not only the first
--   * an account being checked is told the 25 it can use, not 100

-- Every issuer name each allowance has been used for.
CREATE TABLE public.free_allowance_issuers (
  issuer_key text NOT NULL,
  allowance_key text NOT NULL REFERENCES public.free_allowances(allowance_key) ON DELETE CASCADE,
  PRIMARY KEY (issuer_key, allowance_key)
);
ALTER TABLE public.free_allowance_issuers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.free_allowance_issuers FROM PUBLIC, anon, authenticated, service_role;

-- NULL for a name that says nothing about who the issuer is.
CREATE OR REPLACE FUNCTION public.issuer_name_key(_name text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN char_length(k) >= 4
    AND k !~ '^(my|your|our|the|new|test|testing|demo|sample|example|trial|abc|xyz|organi[sz]ation|institute|academy|company|school|college|issuer|name|[0-9])+$' THEN k END
  FROM (SELECT lower(regexp_replace(coalesce(_name, ''), '[[:space:][:punct:]]+', '', 'g'))) AS n(k);
$$;

INSERT INTO public.free_allowance_issuers (issuer_key, allowance_key)
SELECT public.issuer_name_key(issuer_key), allowance_key FROM public.free_allowances WHERE public.issuer_name_key(issuer_key) IS NOT NULL;

-- As in 20261230090000, with the two checks above.
CREATE OR REPLACE FUNCTION public.free_allowance_state(_account_id uuid, _issuer text DEFAULT NULL)
RETURNS TABLE(allowance_key text, state text, review_reason text, yearly_limit integer, used integer, remaining integer, resets_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  person auth.users;
  allowance public.free_allowances;
  years integer;
  name_key text := public.issuer_name_key(_issuer);
BEGIN
  SELECT u.* INTO person FROM auth.users AS u WHERE u.id = _account_id;
  SELECT l.allowance_key INTO allowance_key FROM public.free_allowance_accounts AS l WHERE l.account_id = _account_id;
  allowance_key := coalesce(allowance_key, public.free_allowance_key(person.email));
  SELECT f.* INTO allowance FROM public.free_allowances AS f WHERE f.allowance_key = free_allowance_state.allowance_key;

  yearly_limit := 100;
  used := 0;
  state := coalesce(allowance.status, 'open');
  review_reason := allowance.review_reason;
  IF allowance.allowance_key IS NOT NULL THEN
    years := extract(year FROM age(now(), allowance.started_at))::integer;
    resets_at := allowance.started_at + make_interval(years => years + 1);
    yearly_limit := allowance.yearly_limit;
    IF years <= allowance.year_number THEN
      yearly_limit := greatest(0, yearly_limit + allowance.extra);
      used := allowance.used;
    END IF;
  END IF;

  IF state = 'open' THEN
    IF name_key IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.free_allowance_issuers AS i JOIN public.free_allowances AS f USING (allowance_key)
      WHERE i.issuer_key = name_key AND f.allowance_key <> free_allowance_state.allowance_key
        AND f.started_at < coalesce(allowance.started_at, 'infinity')
    ) THEN
      state := 'review';
      review_reason := 'same_issuer';
    ELSIF (
      -- Colleagues share one allowance, so together they count once.
      SELECT count(DISTINCT coalesce(l.allowance_key, public.free_allowance_key(u.email), other.user_id::text)) FROM public.signup_attempts AS mine
      JOIN public.signup_attempts AS other ON other.network_hash = mine.network_hash
        AND other.created_at BETWEEN mine.created_at - interval '1 day' AND mine.created_at
      LEFT JOIN auth.users AS u ON u.id = other.user_id
      LEFT JOIN public.free_allowance_accounts AS l ON l.account_id = other.user_id
      WHERE mine.user_id = _account_id
    ) >= 5 THEN
      state := 'review';
      review_reason := 'same_network';
    END IF;
  END IF;

  IF allowance_key IS NULL OR person.email_confirmed_at IS NULL THEN state := 'confirm_email';
  ELSIF public.email_domain_kind(split_part(person.email, '@', 2)) = 'disposable' THEN state := 'disposable_email';
  ELSIF state <> 'held' AND person.phone_confirmed_at IS NULL
    AND (SELECT s.require_phone FROM public.product_settings AS s) THEN state := 'confirm_phone';
  ELSIF state = 'cleared' THEN state := 'open';
  END IF;

  -- An account waiting for a manual check can use 25 straight away.
  remaining := CASE state
    WHEN 'open' THEN greatest(0, yearly_limit - used)
    WHEN 'review' THEN greatest(0, least(yearly_limit, 25) - used)
    ELSE 0 END;
  RETURN NEXT;
END;
$$;

-- As in 20261228090000, and remembers the name.
CREATE OR REPLACE FUNCTION public.charge_certificates(
  _organization_id uuid, _quantity integer, _reason text, _reference_id uuid DEFAULT NULL, _issuer text DEFAULT NULL
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  account uuid;
  issuer text;
  key text;
  free_part integer := 0;
  allowance record;
BEGIN
  IF _quantity IS NULL OR _quantity < 1 THEN RETURN; END IF;
  SELECT o.owner_id, coalesce(nullif(btrim(_issuer), ''), o.name) INTO STRICT account, issuer
  FROM public.organizations AS o WHERE o.id = _organization_id;

  SELECT s.allowance_key INTO key FROM public.free_allowance_state(account, issuer) AS s WHERE s.remaining > 0;
  IF key IS NOT NULL THEN
    INSERT INTO public.free_allowances (allowance_key) VALUES (key) ON CONFLICT DO NOTHING;
    PERFORM 1 FROM public.free_allowances AS f WHERE f.allowance_key = key FOR UPDATE;
    INSERT INTO public.free_allowance_accounts (account_id, allowance_key) VALUES (account, key) ON CONFLICT DO NOTHING;

    SELECT s.* INTO allowance FROM public.free_allowance_state(account, issuer) AS s;
    free_part := least(_quantity, allowance.remaining);
    UPDATE public.free_allowances AS f SET
      used = allowance.used + free_part,
      extra = CASE WHEN y.years > f.year_number THEN 0 ELSE f.extra END,
      year_number = greatest(f.year_number, y.years),
      issuer_key = coalesce(f.issuer_key, public.issuer_name_key(issuer)),
      status = CASE WHEN f.status = 'open' AND allowance.state = 'review' THEN 'review' ELSE f.status END,
      review_reason = allowance.review_reason
    FROM (SELECT extract(year FROM age(now(), started_at))::integer AS years
      FROM public.free_allowances WHERE allowance_key = key) AS y
    WHERE f.allowance_key = key;
    INSERT INTO public.free_allowance_issuers (issuer_key, allowance_key)
    SELECT n.k, key FROM public.issuer_name_key(issuer) AS n(k) WHERE n.k IS NOT NULL ON CONFLICT DO NOTHING;
  END IF;

  IF _quantity > free_part THEN
    UPDATE public.certificate_credit_accounts SET balance = balance - (_quantity - free_part)
    WHERE account_id = account AND balance >= _quantity - free_part;
    IF NOT FOUND THEN RAISE EXCEPTION 'Not enough certificate credits' USING ERRCODE = 'PT402'; END IF;
  END IF;

  INSERT INTO public.certificate_credit_entries
    (account_id, organization_id, allowance_key, reason, free_change, paid_change, reference_id)
  VALUES (account, _organization_id, key, _reason, -free_part, free_part - _quantity, _reference_id);
END;
$$;

-- As in 20261230111000, with the limit an account being checked really has.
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
  RETURN jsonb_build_object('plan', coalesce(public.organization_plan(organization), 'free'), 'state', usage.state, 'free_limit', CASE WHEN usage.state = 'review' THEN least(usage.yearly_limit, 25) ELSE usage.yearly_limit END, 'free_used', usage.used,
    'free_left', usage.remaining, 'resets_at', usage.resets_at, 'paid_left', paid, 'available', paid + usage.remaining);
END;
$$;
