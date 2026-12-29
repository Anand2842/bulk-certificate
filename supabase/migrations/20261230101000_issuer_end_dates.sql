-- An issuer can choose an end date when issuing, for training that must be renewed. With no
-- date, a certificate stays verifiable for as long as Qertiva operates. The record stays either way.
DROP FUNCTION public.issue_certificates(uuid, text, jsonb, jsonb, uuid);
CREATE FUNCTION public.issue_certificates(
  _organization_id uuid,
  _name text,
  _rows jsonb,
  _designs jsonb,
  _request_id uuid,
  _valid_until timestamptz DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  work_id uuid;
  coded_rows jsonb;
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN
    RAISE EXCEPTION 'Organization unavailable' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(_rows) NOT BETWEEN 1 AND 10000 THEN
    RAISE EXCEPTION 'Provide 1 to 10,000 recipients';
  END IF;

  -- A retry after a lost response returns the batch that was already issued.
  PERFORM pg_advisory_xact_lock(hashtextextended(_request_id::text, 0));
  SELECT b.id INTO work_id FROM public.certificate_batches AS b
  WHERE b.generation_request_id = _request_id AND b.organization_id = _organization_id AND b.created_by = auth.uid();
  IF FOUND THEN RETURN work_id; END IF;
  IF _valid_until <= now() THEN RAISE EXCEPTION 'Choose an end date in the future' USING ERRCODE = 'PT400'; END IF;

  SELECT jsonb_agg(r.item || jsonb_build_object('serial_number', public.new_certificate_code()) ORDER BY r.pos)
  INTO coded_rows FROM jsonb_array_elements(_rows) WITH ORDINALITY AS r(item, pos);
  work_id := public.queue_certificate_generation_v2(_organization_id, _name, coded_rows, _designs, _request_id);
  PERFORM public.issue_queued_certificates(work_id);
  IF _valid_until IS NOT NULL THEN
    UPDATE public.certificates SET valid_until = _valid_until WHERE batch_id = work_id;
  END IF;
  RETURN work_id;
END;
$$;
REVOKE ALL ON FUNCTION public.issue_certificates(uuid, text, jsonb, jsonb, uuid, timestamptz) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.issue_certificates(uuid, text, jsonb, jsonb, uuid, timestamptz) TO authenticated;

-- A replacement keeps an end date that has not passed yet.
CREATE FUNCTION public.keep_end_date_on_reissue()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.certificates AS c SET valid_until = original.valid_until
  FROM public.certificates AS original
  WHERE c.id = NEW.replacement_certificate_id AND original.id = NEW.certificate_id AND original.valid_until > now();
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.keep_end_date_on_reissue() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER keep_end_date_on_reissue AFTER INSERT ON public.certificate_lifecycle_events
FOR EACH ROW WHEN (NEW.action = 'reissued') EXECUTE FUNCTION public.keep_end_date_on_reissue();
