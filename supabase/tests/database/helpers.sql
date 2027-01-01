-- Shared by the tests. Each test file wraps itself in BEGIN ... ROLLBACK.
CREATE SCHEMA IF NOT EXISTS t;
CREATE OR REPLACE FUNCTION t.login(_user uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', coalesce(_user::text, ''), true);
$$;
CREATE OR REPLACE FUNCTION t.person(_email text, _confirmed boolean DEFAULT true) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO auth.users (id, email, email_confirmed_at, created_at) VALUES (gen_random_uuid(), _email, CASE WHEN _confirmed THEN now() END, now()) RETURNING id;
$$;
CREATE OR REPLACE FUNCTION t.org(_owner uuid, _name text) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.organizations (name, slug, owner_id) VALUES (_name, gen_random_uuid()::text, _owner) RETURNING id;
$$;
CREATE OR REPLACE FUNCTION t.template(_org uuid) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.templates (organization_id, name, created_by)
  SELECT _org, 'Test design', owner_id FROM public.organizations WHERE id = _org RETURNING id;
$$;
-- Issues a batch the way the app does. The signed-in user must be an admin.
CREATE OR REPLACE FUNCTION t.issue(_org uuid, _count integer, _issuer text DEFAULT NULL, _request uuid DEFAULT gen_random_uuid(), _email text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE design uuid;
BEGIN
  SELECT id INTO design FROM public.templates WHERE organization_id = _org LIMIT 1;
  IF design IS NULL THEN design := t.template(_org); END IF;
  RETURN public.issue_certificates(_org, 'Batch',
    (SELECT jsonb_agg(jsonb_build_object('template_id', design, 'recipient_name', 'Person ' || n,
      'recipient_email', CASE WHEN _email IS NOT NULL THEN format(_email, n) END,
      'recipient_data', jsonb_build_object('course', 'Tally', 'phone', '99'))) FROM generate_series(1, _count) AS n),
    jsonb_build_array(jsonb_build_object('template_id', design, 'verification_fields', jsonb_build_array('course'),
      'config', jsonb_build_object('fields', '[]'::jsonb, 'width', 842, 'height', 595,
        'organizationName', coalesce(_issuer, (SELECT name FROM public.organizations WHERE id = _org))))),
    _request);
END;
$$;
-- Runs a statement that must fail with this SQLSTATE, or one of several.
CREATE OR REPLACE FUNCTION t.fails(_sql text, _code text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE _sql;
  EXCEPTION WHEN OTHERS THEN
    IF position(SQLSTATE IN _code) > 0 THEN RETURN; END IF;
    RAISE EXCEPTION 'Expected % but got % (%) from: %', _code, SQLSTATE, SQLERRM, _sql;
  END;
  RAISE EXCEPTION 'Expected % but it succeeded: %', _code, _sql;
END;
$$;
CREATE OR REPLACE FUNCTION t.is(_got anyelement, _want anyelement, _what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF _got IS DISTINCT FROM _want THEN RAISE EXCEPTION '%: got %, wanted %', _what, _got, _want; END IF; END;
$$;
-- Moves checks into the past. Events cannot be changed, so the rule is lifted for this one statement.
CREATE OR REPLACE FUNCTION t.age_checks(_by interval, _where text DEFAULT 'true') RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  ALTER TABLE public.certificate_verifications DISABLE TRIGGER keep_check_details;
  EXECUTE format('UPDATE public.certificate_verifications SET verified_at = verified_at - %L::interval WHERE %s', _by, _where);
  ALTER TABLE public.certificate_verifications ENABLE TRIGGER keep_check_details;
END;
$$;
GRANT USAGE ON SCHEMA t TO anon, authenticated, service_role;
