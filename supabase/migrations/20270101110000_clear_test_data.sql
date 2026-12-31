-- A batch that issued certificates is never deleted, by its issuer or by Qertiva. Its certificates are revoked, ended or reissued.
-- The one exception is a test organisation, which only support can clear and only through support_clear_test_data below.
-- That function alone sets qertiva.clearing_test. No request to the API can set it.
CREATE FUNCTION public.is_clearing_test()
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$ SELECT coalesce(current_setting('qertiva.clearing_test', true), '') = 'on' $$;

CREATE OR REPLACE FUNCTION public.keep_issued_certificates()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF public.is_clearing_test() THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Issued certificates are never deleted, so their QR codes always work. You can revoke, end or reissue a certificate instead.' USING ERRCODE = 'PT409';
END;
$$;
CREATE OR REPLACE FUNCTION public.keep_issued_batches()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_clearing_test() AND EXISTS (SELECT 1 FROM public.certificates AS c WHERE c.batch_id = OLD.id AND c.status <> 'draft') THEN
    RAISE EXCEPTION 'This batch has issued certificates, so it cannot be deleted. You can revoke, end or reissue its certificates instead.' USING ERRCODE = 'PT409';
  END IF;
  RETURN OLD;
END;
$$;
CREATE OR REPLACE FUNCTION public.keep_certificate_records()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_LEVEL = 'ROW' AND public.is_clearing_test() THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Issued certificates, their checks and their history are never deleted.' USING ERRCODE = 'PT409';
END;
$$;

-- Otherwise a batch could be emptied by moving its certificates out, and then deleted.
CREATE FUNCTION public.keep_certificate_batch()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'An issued certificate stays in its batch.' USING ERRCODE = 'PT409';
END;
$$;
CREATE TRIGGER keep_certificate_batch BEFORE UPDATE OF batch_id ON public.certificates
FOR EACH ROW WHEN (OLD.status <> 'draft' AND OLD.batch_id IS NOT NULL AND NEW.batch_id IS DISTINCT FROM OLD.batch_id) EXECUTE FUNCTION public.keep_certificate_batch();

-- Clears the batches, certificates and print orders of a test organisation. The organisation, its designs and its credits stay.
-- It must have been marked as a test before it issued anything, so marking a real organisation cannot be a way to wipe it.
CREATE FUNCTION public.support_clear_test_data(_organization_id uuid, _reason text, _request_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := public.require_support();
  test boolean;
  marked timestamptz;
BEGIN
  SELECT is_test INTO test FROM public.organizations WHERE id = _organization_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Organisation unavailable' USING ERRCODE = 'PT404'; END IF;
  IF NOT test THEN RAISE EXCEPTION 'Only a test organisation can be cleared. Nothing was deleted.' USING ERRCODE = 'PT409'; END IF;
  -- When it last became a test organisation.
  SELECT min(s.created_at) INTO marked FROM public.support_actions AS s
  WHERE s.organization_id = _organization_id AND s.action = 'set_test_organization' AND s.detail->>'on' = 'true' AND s.created_at > coalesce((
    SELECT max(o.created_at) FROM public.support_actions AS o
    WHERE o.organization_id = _organization_id AND o.action = 'set_test_organization' AND o.detail->>'on' = 'false'), '-infinity');
  IF marked IS NULL OR EXISTS (SELECT 1 FROM public.certificates AS c WHERE c.organization_id = _organization_id AND c.status <> 'draft' AND c.created_at < marked)
    OR EXISTS (SELECT 1 FROM public.print_issuances AS p WHERE p.organization_id = _organization_id AND p.issued_at < marked) THEN
    RAISE EXCEPTION 'This organisation issued certificates before it was marked as a test, so they are kept. Nothing was deleted.' USING ERRCODE = 'PT409';
  END IF;

  INSERT INTO public.support_actions (id, actor_id, organization_id, action, detail, reason)
  VALUES (_request_id, actor, _organization_id, 'clear_test_data', jsonb_build_object(
    'batches', (SELECT count(*) FROM public.certificate_batches WHERE organization_id = _organization_id),
    'certificates', (SELECT count(*) FROM public.certificates WHERE organization_id = _organization_id),
    'printed', (SELECT count(*) FROM public.print_issuances WHERE organization_id = _organization_id)), _reason) ON CONFLICT (id) DO NOTHING;
  IF NOT FOUND THEN RETURN; END IF; -- the same press, sent twice

  PERFORM set_config('qertiva.clearing_test', 'on', true);
  DELETE FROM public.print_orders WHERE organization_id = _organization_id;
  DELETE FROM public.certificate_lifecycle_events WHERE certificate_id IN (SELECT id FROM public.certificates WHERE organization_id = _organization_id);
  DELETE FROM public.certificates WHERE organization_id = _organization_id;
  DELETE FROM public.certificate_batches WHERE organization_id = _organization_id;
  PERFORM set_config('qertiva.clearing_test', '', true);
END;
$$;
REVOKE ALL ON FUNCTION public.is_clearing_test(), public.keep_certificate_batch(), public.support_clear_test_data(uuid, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.support_clear_test_data(uuid, text, uuid) TO authenticated;
