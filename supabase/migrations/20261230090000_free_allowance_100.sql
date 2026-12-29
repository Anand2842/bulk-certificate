-- 100 free certificates a year, down from 250. Limits that support changed by hand are kept.
-- Publish the website that says 100 first, then apply this.

ALTER TABLE public.free_allowances ALTER COLUMN yearly_limit SET DEFAULT 100;
UPDATE public.free_allowances SET yearly_limit = 100 WHERE yearly_limit = 250;

-- Same as 20261228150000 except for the limit shown to an account that has not issued yet.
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
      SELECT 1 FROM public.free_allowances AS f
      WHERE f.issuer_key = name_key AND f.allowance_key <> free_allowance_state.allowance_key
        AND f.started_at < coalesce(allowance.started_at, 'infinity')
    ) THEN
      state := 'review';
      review_reason := 'same_issuer';
    ELSIF (
      SELECT count(*) FROM public.signup_attempts AS mine
      JOIN public.signup_attempts AS other ON other.network_hash = mine.network_hash
        AND other.created_at BETWEEN mine.created_at - interval '1 day' AND mine.created_at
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
