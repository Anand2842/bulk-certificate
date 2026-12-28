-- Every organisation gets 100 free certificates a year. The allowance belongs to the
-- organisation's email domain, or to one mailbox when the owner uses a public provider,
-- so a second login does not bring a second allowance. Bought credits stay in
-- certificate_credit_accounts and never expire. The free ones are used first.

CREATE TABLE public.product_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  require_phone boolean NOT NULL DEFAULT false, -- phone code before free certificates; built, switched off
  signup_salt uuid NOT NULL DEFAULT gen_random_uuid()
);
INSERT INTO public.product_settings DEFAULT VALUES;

CREATE TABLE public.email_domain_rules (
  domain text PRIMARY KEY CHECK (domain = lower(domain)),
  kind text NOT NULL CHECK (kind IN ('public', 'disposable'))
);

CREATE TABLE public.free_allowances (
  allowance_key text PRIMARY KEY CHECK (allowance_key ~ '^(domain|mail):'),
  yearly_limit integer NOT NULL DEFAULT 100 CHECK (yearly_limit >= 0),
  extra integer NOT NULL DEFAULT 0, -- given by support, for the current year only
  used integer NOT NULL DEFAULT 0 CHECK (used >= 0),
  started_at timestamptz NOT NULL DEFAULT now(),
  year_number integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'review', 'cleared', 'held')),
  review_reason text CHECK (review_reason IN ('same_issuer', 'same_network', 'support')),
  issuer_key text
);
CREATE INDEX free_allowances_issuer_idx ON public.free_allowances(issuer_key) WHERE issuer_key IS NOT NULL;
CREATE INDEX free_allowances_review_idx ON public.free_allowances(started_at) WHERE status IN ('review', 'held');

-- The first allowance an account uses stays with it, even if its email changes later.
CREATE TABLE public.free_allowance_accounts (
  account_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  allowance_key text NOT NULL REFERENCES public.free_allowances(allowance_key)
);
CREATE INDEX free_allowance_accounts_key_idx ON public.free_allowance_accounts(allowance_key);

-- Every change to free or bought certificates, so a balance can always be explained.
CREATE TABLE public.certificate_credit_entries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  organization_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  allowance_key text,
  reason text NOT NULL CHECK (reason IN ('issue', 'print', 'extend', 'purchase', 'refund', 'refund_failed', 'support')),
  free_change integer NOT NULL DEFAULT 0,
  paid_change integer NOT NULL DEFAULT 0,
  reference_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX certificate_credit_entries_account_idx ON public.certificate_credit_entries(account_id, created_at DESC);

CREATE TABLE public.signup_attempts (
  user_id uuid PRIMARY KEY,
  network_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX signup_attempts_network_idx ON public.signup_attempts(network_hash, created_at);

ALTER TABLE public.product_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_domain_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.free_allowances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.free_allowance_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificate_credit_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.signup_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_settings, public.email_domain_rules, public.free_allowances,
  public.free_allowance_accounts, public.certificate_credit_entries, public.signup_attempts
FROM PUBLIC, anon, authenticated, service_role;

-- Accounts that already hold credits keep them. New accounts start with none, because
-- their free certificates now come from the yearly allowance.
ALTER TABLE public.certificate_credit_accounts ALTER COLUMN balance SET DEFAULT 0;

-- 'disposable', 'public' or NULL. A listed domain also covers its subdomains.
CREATE FUNCTION public.email_domain_kind(_domain text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH parts AS (SELECT string_to_array(lower(_domain), '.') AS p)
  SELECT r.kind FROM parts
  CROSS JOIN LATERAL generate_series(1, array_length(p, 1) - 1) AS n
  JOIN public.email_domain_rules AS r ON r.domain = array_to_string(p[n:], '.')
  ORDER BY (r.kind = 'disposable') DESC LIMIT 1;
$$;

-- One key per organisation. mail.acme.in and acme.in are the same organisation, and so are
-- a.b@gmail.com and ab+test@gmail.com.
CREATE FUNCTION public.free_allowance_key(_email text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  address text := lower(btrim(_email));
  local_part text := split_part(address, '@', 1);
  host text := split_part(address, '@', 2);
  labels text[] := string_to_array(host, '.');
  size integer := array_length(labels, 1);
BEGIN
  IF local_part = '' OR size IS NULL OR size < 2 THEN RETURN NULL; END IF;
  IF public.email_domain_kind(host) = 'public' THEN
    local_part := split_part(local_part, '+', 1);
    IF host IN ('gmail.com', 'googlemail.com') THEN
      host := 'gmail.com';
      local_part := replace(local_part, '.', '');
    END IF;
    RETURN 'mail:' || local_part || '@' || host;
  END IF;
  -- acme.co.in and school.ac.in need three labels.
  IF size > 2 AND char_length(labels[size]) = 2
    AND labels[size - 1] IN ('co', 'com', 'org', 'net', 'ac', 'edu', 'gov', 'nic', 'res', 'gen', 'firm', 'ind', 'mil', 'sch') THEN
    RETURN 'domain:' || array_to_string(labels[size - 2:], '.');
  END IF;
  RETURN 'domain:' || array_to_string(labels[size - 1:], '.');
END;
$$;

CREATE FUNCTION public.issuer_name_key(_name text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN char_length(k) >= 4 AND k <> 'myorganization' THEN k END
  FROM (SELECT lower(regexp_replace(coalesce(_name, ''), '[[:space:][:punct:]]+', '', 'g'))) AS n(k);
$$;

-- What an account may still issue for free. This only reads: charge_certificates() spends.
CREATE FUNCTION public.free_allowance_state(_account_id uuid, _issuer text DEFAULT NULL)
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

-- The only place certificates are paid for. The allowance row is locked before it is
-- read, so two batches at the same moment cannot spend the same free certificates.
CREATE FUNCTION public.charge_certificates(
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

-- Charging once per statement instead of once per row keeps a 10,000-certificate batch fast.
DROP TRIGGER charge_certificate_credit ON public.certificates;
DROP FUNCTION public.charge_certificate_credit();

CREATE FUNCTION public.guard_certificate_identity()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.organization_id <> OLD.organization_id
    OR NEW.verification_token <> OLD.verification_token
    OR NEW.serial_number <> OLD.serial_number THEN
    RAISE EXCEPTION 'Certificate identity cannot change';
  END IF;
  IF OLD.status <> 'draft' AND NEW.status = 'draft' THEN
    RAISE EXCEPTION 'An issued certificate cannot become a draft';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_certificate_identity
BEFORE UPDATE OF status, organization_id, serial_number, verification_token ON public.certificates
FOR EACH ROW EXECUTE FUNCTION public.guard_certificate_identity();

CREATE FUNCTION public.charge_issued_certificates()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE issued record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    FOR issued IN
      SELECT n.organization_id, n.batch_id, count(*)::integer AS quantity FROM new_rows AS n
      WHERE n.status <> 'draft' GROUP BY 1, 2 ORDER BY 1, 2
    LOOP
      PERFORM public.charge_certificates(issued.organization_id, issued.quantity, 'issue', issued.batch_id,
        (SELECT min(d.render_config->>'organizationName') FROM public.certificate_batch_designs AS d WHERE d.batch_id = issued.batch_id));
    END LOOP;
  ELSE
    FOR issued IN
      SELECT n.organization_id, n.batch_id, count(*)::integer AS quantity
      FROM new_rows AS n JOIN old_rows AS o ON o.id = n.id
      WHERE o.status = 'draft' AND n.status <> 'draft' GROUP BY 1, 2 ORDER BY 1, 2
    LOOP
      PERFORM public.charge_certificates(issued.organization_id, issued.quantity, 'issue', issued.batch_id,
        (SELECT min(d.render_config->>'organizationName') FROM public.certificate_batch_designs AS d WHERE d.batch_id = issued.batch_id));
    END LOOP;
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER charge_inserted_certificates AFTER INSERT ON public.certificates
REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.charge_issued_certificates();
CREATE TRIGGER charge_activated_certificates AFTER UPDATE ON public.certificates
REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.charge_issued_certificates();

-- The owner pays for an organisation's certificates, so members cannot hand that to someone else.
CREATE FUNCTION public.guard_organization_owner()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') AND NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    RAISE EXCEPTION 'Contact support to change the owner' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_organization_owner BEFORE UPDATE OF owner_id ON public.organizations
FOR EACH ROW EXECUTE FUNCTION public.guard_organization_owner();

CREATE FUNCTION public.available_certificates(_account_id uuid, _issuer text DEFAULT NULL)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT a.balance FROM public.certificate_credit_accounts AS a WHERE a.account_id = _account_id), 0)
    + (SELECT s.remaining FROM public.free_allowance_state(_account_id, _issuer) AS s);
$$;

CREATE OR REPLACE FUNCTION public.certificate_credit_balance(_organization_id uuid)
RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_org_member(auth.uid(), _organization_id) THEN
    RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT public.available_certificates(o.owner_id, o.name) FROM public.organizations AS o WHERE o.id = _organization_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.my_certificate_credit_balance()
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN auth.uid() IS NOT NULL THEN public.available_certificates(auth.uid()) END;
$$;

-- The usage meter. Without an organisation it describes the signed-in account's own.
-- It also saves a review flag, because a refused batch rolls everything else back.
CREATE FUNCTION public.get_certificate_usage(_organization_id uuid DEFAULT NULL, _issuer text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  account uuid := auth.uid();
  issuer text := nullif(btrim(_issuer), '');
  usage record;
  paid integer;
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
  RETURN jsonb_build_object('state', usage.state, 'free_limit', usage.yearly_limit, 'free_used', usage.used,
    'free_left', usage.remaining, 'resets_at', usage.resets_at, 'paid_left', paid, 'available', paid + usage.remaining);
END;
$$;

-- Same function as before, but it now looks at the free allowance and bought credits together.
CREATE OR REPLACE FUNCTION public.queue_certificate_generation(
  _organization_id uuid,
  _template_id uuid,
  _name text,
  _rows jsonb,
  _config jsonb,
  _verification_fields text[]
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  row_count integer;
  work_id uuid;
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN
    RAISE EXCEPTION 'Organization unavailable' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.templates
    WHERE id = _template_id AND organization_id = _organization_id
  ) THEN
    RAISE EXCEPTION 'Template unavailable' USING ERRCODE = '42501';
  END IF;
  IF _config IS NULL OR jsonb_typeof(_config) <> 'object'
    OR jsonb_typeof(_config->'fields') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Render configuration required';
  END IF;
  IF _rows IS NULL OR jsonb_typeof(_rows) <> 'array' THEN
    RAISE EXCEPTION 'Provide 1 to 10,000 recipients';
  END IF;
  row_count := jsonb_array_length(_rows);
  IF row_count NOT BETWEEN 1 AND 10000 THEN
    RAISE EXCEPTION 'Provide 1 to 10,000 recipients';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(_rows) AS r(recipient_name text, serial_number text)
    WHERE r.recipient_name IS NULL OR char_length(btrim(r.recipient_name)) NOT BETWEEN 1 AND 180
      OR r.serial_number IS NULL OR char_length(btrim(r.serial_number)) NOT BETWEEN 1 AND 120
      OR r.recipient_name ~ '[[:cntrl:]]' OR r.serial_number ~ '[[:cntrl:]]'
  ) OR (
    SELECT count(DISTINCT btrim(r.serial_number))
    FROM jsonb_to_recordset(_rows) AS r(serial_number text)
  ) <> row_count OR EXISTS (
    SELECT 1 FROM jsonb_to_recordset(_rows) AS r(serial_number text)
    JOIN public.certificates AS c ON c.serial_number = btrim(r.serial_number)
  ) THEN
    RAISE EXCEPTION 'Provide one nonblank name and unique serial number per row';
  END IF;

  IF (SELECT public.available_certificates(o.owner_id, coalesce(nullif(btrim(_config->>'organizationName'), ''), o.name))
      FROM public.organizations AS o WHERE o.id = _organization_id) < row_count THEN
    RAISE EXCEPTION 'Not enough certificate credits' USING ERRCODE = 'PT402';
  END IF;

  INSERT INTO public.certificate_batches (
    organization_id, template_id, name, total_count, status, created_by,
    recipient_rows, render_config, verification_fields
  ) VALUES (
    _organization_id, _template_id,
    left(coalesce(nullif(btrim(_name), ''), 'Certificate batch'), 120),
    row_count, 'pending', auth.uid(),
    _rows, _config, coalesce(_verification_fields, '{}'::text[])
  ) RETURNING id INTO work_id;

  RETURN work_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.commit_print_release(_id uuid, _revision integer, _proof_id uuid, _path text, _actor uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  job public.print_orders;
  proof public.print_proofs;
BEGIN
  SELECT * INTO job FROM public.print_orders WHERE id = _id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_org_admin(_actor, job.organization_id) THEN
    RAISE EXCEPTION 'Print order unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO proof FROM public.print_proofs WHERE id = _proof_id AND order_id = _id;
  IF proof.released_at IS NOT NULL AND proof.press_path = _path THEN RETURN; END IF;
  IF job.revision IS DISTINCT FROM _revision OR job.status <> 'approved' OR proof.status IS DISTINCT FROM 'approved'
    OR proof.released_at IS NOT NULL OR proof.snapshot IS DISTINCT FROM job.roster THEN
    RAISE EXCEPTION 'Release requires the current approved proof' USING ERRCODE = 'PT409';
  END IF;
  IF _path NOT LIKE job.organization_id::text || '/' || _id::text || '/press/%'
    OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'print-desk' AND name = _path) THEN
    RAISE EXCEPTION 'Upload the press file before releasing';
  END IF;

  PERFORM public.charge_certificates(job.organization_id, jsonb_array_length(proof.print_rows), 'print', _id, job.vendor_name);

  UPDATE public.print_issuances AS i SET status = 'reissued'
    FROM jsonb_to_recordset(proof.print_rows) AS changed(attendee_id text)
    WHERE i.order_id = _id AND i.status = 'active' AND i.attendee_id = changed.attendee_id;
  INSERT INTO public.print_issuances (organization_id, order_id, proof_id, page_index,
    attendee_id, recipient_name, serial_number, verification_token)
    SELECT job.organization_id, _id, proof.id, (pos - 1)::integer,
      row->>'attendee_id', row->>'recipient_name', row->>'serial_number', row->>'verification_token'
    FROM jsonb_array_elements(proof.print_rows) WITH ORDINALITY AS rows(row, pos);
  UPDATE public.print_proofs SET press_path = _path, released_at = now() WHERE id = proof.id;
  UPDATE public.print_orders SET status = 'print_ready', revision = revision + 1 WHERE id = _id;
END;
$$;

CREATE OR REPLACE FUNCTION public.settle_certificate_credit_order(
  _provider_order_id text, _provider_payment_id text, _amount_paise integer
)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE purchase public.certificate_credit_orders%ROWTYPE;
BEGIN
  SELECT * INTO STRICT purchase FROM public.certificate_credit_orders
  WHERE provider_order_id = _provider_order_id FOR UPDATE;

  IF purchase.amount_paise IS DISTINCT FROM _amount_paise OR nullif(_provider_payment_id, '') IS NULL
    OR (purchase.provider_payment_id IS NOT NULL AND purchase.provider_payment_id <> _provider_payment_id) THEN
    RAISE EXCEPTION 'Payment does not match the order';
  END IF;

  IF purchase.paid_at IS NULL THEN
    UPDATE public.certificate_credit_orders
    SET paid_at = now(), provider_payment_id = _provider_payment_id WHERE id = purchase.id;
    INSERT INTO public.certificate_credit_accounts AS wallet (account_id, balance)
    VALUES (purchase.account_id, purchase.quantity)
    ON CONFLICT (account_id) DO UPDATE SET balance = wallet.balance + purchase.quantity;
    INSERT INTO public.certificate_credit_entries (account_id, reason, paid_change, reference_id)
    VALUES (purchase.account_id, 'purchase', purchase.quantity, purchase.id);
  END IF;
  RETURN public.available_certificates(purchase.account_id);
END;
$$;

-- Supabase Auth calls this before it creates an account (Authentication > Hooks >
-- Before User Created). It refuses throwaway addresses and too many sign-ups from one
-- network. The network address is stored only as a salted hash, for 30 days.
CREATE FUNCTION public.check_new_user(event jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  address inet;
  network text;
BEGIN
  IF public.email_domain_kind(split_part(event->'user'->>'email', '@', 2)) = 'disposable' THEN
    RETURN jsonb_build_object('error', jsonb_build_object('http_code', 422,
      'message', 'Temporary email addresses can''t be used. Sign up with your work or personal email.'));
  END IF;

  BEGIN
    address := nullif(event->'metadata'->>'ip_address', '')::inet;
  EXCEPTION WHEN invalid_text_representation THEN
    address := NULL;
  END;
  IF address IS NULL THEN RETURN '{}'::jsonb; END IF;
  -- One home or phone gets a whole IPv6 /64.
  IF family(address) = 6 THEN address := network(set_masklen(address, 64)); END IF;
  SELECT encode(sha256(convert_to(s.signup_salt::text || host(address), 'UTF8')), 'hex') INTO network
  FROM public.product_settings AS s;

  IF (SELECT count(*) FROM public.signup_attempts AS a
      WHERE a.network_hash = network AND a.created_at > now() - interval '1 day') >= 20 THEN
    RETURN jsonb_build_object('error', jsonb_build_object('http_code', 429,
      'message', 'Too many new accounts from this network today. Try again tomorrow, or email us.'));
  END IF;
  INSERT INTO public.signup_attempts (user_id, network_hash)
  VALUES (coalesce((event->'user'->>'id')::uuid, gen_random_uuid()), network) ON CONFLICT DO NOTHING;
  DELETE FROM public.signup_attempts WHERE created_at < now() - interval '30 days';
  RETURN '{}'::jsonb;
END;
$$;

REVOKE ALL ON FUNCTION public.email_domain_kind(text), public.free_allowance_key(text), public.issuer_name_key(text),
  public.free_allowance_state(uuid, text), public.charge_certificates(uuid, integer, text, uuid, text),
  public.guard_certificate_identity(), public.charge_issued_certificates(), public.guard_organization_owner(),
  public.available_certificates(uuid, text), public.get_certificate_usage(uuid, text), public.check_new_user(jsonb)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_certificate_usage(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.check_new_user(jsonb) TO supabase_auth_admin;
