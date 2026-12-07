-- A press export is a private derivative of a released proof. It cannot
-- reissue attendees, change the approved roster or consume credits.
CREATE TABLE public.print_press_exports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.print_orders(id) ON DELETE CASCADE,
  proof_id uuid NOT NULL REFERENCES public.print_proofs(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL REFERENCES auth.users(id),
  source_path text NOT NULL,
  profile_path text NOT NULL,
  profile_name text NOT NULL CHECK (char_length(profile_name) BETWEEN 1 AND 180),
  pages_total integer NOT NULL CHECK (pages_total BETWEEN 1 AND 10000),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','rendering','uploading','succeeded','failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  lease_token uuid,
  output_path text,
  last_error text CHECK (last_error IN ('render','storage','profile','preflight','approval','interrupted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (proof_id, profile_path)
);
ALTER TABLE public.print_press_exports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.print_press_exports FROM PUBLIC, anon, authenticated, service_role;
CREATE INDEX print_press_exports_by_proof ON public.print_press_exports(proof_id, created_at DESC, id);
CREATE INDEX print_press_exports_pending ON public.print_press_exports(available_at, created_at)
  WHERE status IN ('queued','rendering','uploading');

CREATE FUNCTION public.get_print_press_export(_proof_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('id', x.id, 'status', x.status, 'profile_name', x.profile_name,
    'profile_path', x.profile_path, 'pages_total', x.pages_total, 'output_path', x.output_path,
    'last_error', x.last_error)
  FROM public.print_press_exports AS x JOIN public.print_orders AS o ON o.id = x.order_id
  WHERE x.proof_id = _proof_id AND public.is_org_member(auth.uid(), o.organization_id)
  ORDER BY x.created_at DESC, x.id DESC LIMIT 1;
$$;

CREATE FUNCTION public.queue_print_press_export(_id uuid, _proof_id uuid, _profile_path text, _profile_name text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  job public.print_orders := public.print_admin_order(_id);
  proof public.print_proofs;
  active public.print_press_exports;
  export_id uuid;
  prefix text := job.organization_id::text || '/' || _id::text || '/icc/';
BEGIN
  SELECT * INTO proof FROM public.print_proofs WHERE id = _proof_id AND order_id = _id;
  IF NOT FOUND OR proof.released_at IS NULL OR proof.press_path IS NULL THEN
    RAISE EXCEPTION 'Release the approved proof before creating a press export' USING ERRCODE = 'PT409';
  END IF;
  IF _profile_path IS NULL OR left(_profile_path, length(prefix)) <> prefix
    OR substring(_profile_path FROM length(prefix) + 1) !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}\.icc$'
    OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'print-desk' AND name = _profile_path) THEN
    RAISE EXCEPTION 'Upload the printer CMYK ICC profile first';
  END IF;

  SELECT * INTO active FROM public.print_press_exports
    WHERE proof_id = _proof_id AND status IN ('queued','rendering','uploading');
  IF FOUND THEN
    IF active.profile_path = _profile_path THEN RETURN active.id; END IF;
    RAISE EXCEPTION 'A press export is already running for this proof' USING ERRCODE = 'PT409';
  END IF;

  INSERT INTO public.print_press_exports AS x (
    order_id, proof_id, requested_by, source_path, profile_path, profile_name, pages_total
  ) VALUES (
    _id, _proof_id, auth.uid(), proof.press_path, _profile_path, btrim(_profile_name), jsonb_array_length(proof.print_rows)
  )
  ON CONFLICT (proof_id, profile_path) DO UPDATE SET
    status = CASE WHEN x.status = 'failed' THEN 'queued' ELSE x.status END,
    last_error = CASE WHEN x.status = 'failed' THEN NULL ELSE x.last_error END,
    attempts = CASE WHEN x.status = 'failed' THEN 0 ELSE x.attempts END,
    requested_by = excluded.requested_by,
    available_at = now()
  RETURNING id INTO export_id;
  RETURN export_id;
END;
$$;

CREATE FUNCTION public.claim_print_press_export()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE x public.print_press_exports;
BEGIN
  UPDATE public.print_press_exports SET status = 'failed', last_error = 'interrupted',
    lease_token = NULL, lease_until = NULL
  WHERE status IN ('rendering','uploading') AND lease_until <= now() AND attempts >= 3;

  WITH pending AS (
    SELECT id FROM public.print_press_exports WHERE attempts < 3 AND (
      (status = 'queued' AND available_at <= now())
      OR (status IN ('rendering','uploading') AND lease_until <= now())
    )
    ORDER BY available_at, created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
  )
  UPDATE public.print_press_exports AS e SET status = 'rendering', attempts = e.attempts + 1,
    lease_token = gen_random_uuid(), lease_until = now() + interval '2 minutes'
  FROM pending WHERE e.id = pending.id RETURNING e.* INTO x;
  IF NOT FOUND THEN RETURN NULL; END IF;

  RETURN (
    SELECT jsonb_build_object('id', x.id, 'lease_token', x.lease_token,
      'press_path', o.organization_id::text || '/' || x.order_id::text || '/press/pdfx/' || x.id::text || '/' || x.lease_token::text || '.pdf',
      'order', jsonb_build_object('artwork_path', x.source_path),
      'profile_path', x.profile_path, 'pages_total', x.pages_total)
    FROM public.print_orders AS o WHERE o.id = x.order_id
  );
END;
$$;

CREATE FUNCTION public.update_print_press_export(_job_id uuid, _lease_token uuid, _pages integer, _uploading boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.print_press_exports SET status = CASE WHEN _uploading THEN 'uploading' ELSE status END,
    lease_until = now() + interval '2 minutes'
  WHERE id = _job_id AND lease_token = _lease_token AND lease_until > now()
    AND status IN ('rendering','uploading');
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.fail_print_press_export(_job_id uuid, _lease_token uuid, _reason text, _retry boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.print_press_exports SET status = CASE WHEN _retry AND attempts < 3 THEN 'queued' ELSE 'failed' END,
    available_at = now() + make_interval(secs => attempts * 15),
    last_error = _reason, lease_token = NULL, lease_until = NULL
  WHERE id = _job_id AND lease_token = _lease_token AND lease_until > now()
    AND status IN ('rendering','uploading');
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.finish_print_press_export(_job_id uuid, _lease_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  x public.print_press_exports;
  workspace uuid;
  path text;
BEGIN
  SELECT * INTO x FROM public.print_press_exports WHERE id = _job_id FOR UPDATE;
  IF NOT FOUND OR _lease_token IS NULL THEN RETURN false; END IF;
  SELECT organization_id INTO workspace FROM public.print_orders WHERE id = x.order_id;
  path := workspace::text || '/' || x.order_id::text || '/press/pdfx/' || x.id::text || '/' || _lease_token::text || '.pdf';
  IF x.status = 'succeeded' THEN RETURN x.output_path = path; END IF;
  IF x.status <> 'uploading' OR x.lease_token IS DISTINCT FROM _lease_token OR x.lease_until <= now() THEN RETURN false; END IF;
  IF NOT public.is_org_admin(x.requested_by, workspace) OR NOT EXISTS (
    SELECT 1 FROM public.print_proofs AS p WHERE p.id = x.proof_id
      AND p.order_id = x.order_id AND p.released_at IS NOT NULL AND p.press_path = x.source_path
  ) THEN
    UPDATE public.print_press_exports SET status = 'failed', last_error = 'approval',
      lease_token = NULL, lease_until = NULL WHERE id = _job_id;
    RETURN false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'print-desk' AND name = path) THEN
    RAISE EXCEPTION 'Upload the checked PDF/X-4 export first';
  END IF;
  UPDATE public.print_press_exports SET status = 'succeeded', output_path = path, last_error = NULL,
    lease_token = NULL, lease_until = NULL WHERE id = _job_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION
  public.get_print_press_export(uuid), public.queue_print_press_export(uuid,uuid,text,text),
  public.claim_print_press_export(), public.update_print_press_export(uuid,uuid,integer,boolean),
  public.fail_print_press_export(uuid,uuid,text,boolean), public.finish_print_press_export(uuid,uuid)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_print_press_export(uuid), public.queue_print_press_export(uuid,uuid,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_print_press_export(), public.update_print_press_export(uuid,uuid,integer,boolean),
  public.fail_print_press_export(uuid,uuid,text,boolean), public.finish_print_press_export(uuid,uuid) TO service_role;

