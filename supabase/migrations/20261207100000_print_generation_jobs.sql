-- The worker owns press rendering. An approved proof remains the source of
-- truth, even if another worker reclaims an expired job.
CREATE TABLE public.print_generation_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.print_orders(id) ON DELETE CASCADE,
  proof_id uuid NOT NULL UNIQUE REFERENCES public.print_proofs(id) ON DELETE CASCADE,
  order_revision integer NOT NULL,
  requested_by uuid NOT NULL REFERENCES auth.users(id),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'rendering', 'uploading', 'succeeded', 'failed', 'cancelled')),
  pages_total integer NOT NULL CHECK (pages_total BETWEEN 1 AND 10000),
  pages_done integer NOT NULL DEFAULT 0 CHECK (pages_done >= 0 AND pages_done <= pages_total),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid,
  lease_until timestamptz,
  last_error text CHECK (last_error IN ('render', 'storage', 'credits', 'interrupted', 'approval')),
  press_path text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.print_generation_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.print_generation_jobs FROM PUBLIC, anon, authenticated, service_role;
CREATE INDEX print_generation_pending_idx ON public.print_generation_jobs(available_at, created_at)
WHERE status IN ('queued', 'rendering', 'uploading');
CREATE INDEX print_generation_order_idx ON public.print_generation_jobs(order_id, created_at DESC);

-- All Print Desk releases now debit their approved page count together.
-- Ordinary certificate issuance keeps its existing per-certificate trigger.
DROP TRIGGER charge_print_certificate_credit ON public.print_issuances;

CREATE OR REPLACE FUNCTION public.list_print_orders(_organization_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(
    (to_jsonb(o) - 'roster' - 'upload_token') || jsonb_build_object(
      'quantity', jsonb_array_length(o.roster), 'generation_status', worker.status
    ) ORDER BY o.updated_at DESC
  ), '[]')
  FROM public.print_orders AS o
  LEFT JOIN LATERAL (
    SELECT q.status FROM public.print_generation_jobs AS q WHERE q.order_id = o.id AND q.order_revision = o.revision
    ORDER BY q.created_at DESC LIMIT 1
  ) AS worker ON true
  WHERE o.organization_id = _organization_id AND public.is_org_member(auth.uid(), _organization_id);
$$;

CREATE OR REPLACE FUNCTION public.save_print_roster(_id uuid, _revision integer, _rows jsonb, _merge boolean, _upload_token uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  job public.print_orders;
  next_roster jsonb;
BEGIN
  IF _revision IS NULL OR _merge IS NULL THEN RAISE EXCEPTION 'Roster revision required'; END IF;
  IF _upload_token IS NULL THEN
    job := public.print_admin_order(_id, _revision);
  ELSE
    SELECT * INTO job FROM public.print_orders
    WHERE id = _id AND upload_token = _upload_token AND status IN ('draft', 'changes_requested')
      AND revision = _revision FOR UPDATE;
    IF NOT FOUND OR jsonb_array_length(job.roster) > 0 THEN
      RAISE EXCEPTION 'Roster link unavailable' USING ERRCODE = '42501';
    END IF;
    _merge := false;
  END IF;
  IF job.status IN ('delivered', 'closed') THEN RAISE EXCEPTION 'Order is locked'; END IF;
  IF _rows IS NULL OR jsonb_typeof(_rows) <> 'array' OR jsonb_array_length(_rows) NOT BETWEEN 1 AND 10000 THEN
    RAISE EXCEPTION 'Provide 1 to 10,000 attendees';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(_rows) AS r(attendee_id text, recipient_name text)
    WHERE r.attendee_id IS NULL OR char_length(btrim(r.attendee_id)) NOT BETWEEN 1 AND 120
      OR r.recipient_name IS NULL OR char_length(btrim(r.recipient_name)) NOT BETWEEN 1 AND 180
      OR r.attendee_id ~ '[[:cntrl:]]' OR r.recipient_name ~ '[[:cntrl:]]'
  ) OR (SELECT count(DISTINCT btrim(r.attendee_id)) FROM jsonb_to_recordset(_rows) AS r(attendee_id text))
    <> jsonb_array_length(_rows) THEN
    RAISE EXCEPTION 'Provide one nonblank name and unique ID per row';
  END IF;
  IF NOT _merge AND EXISTS (SELECT 1 FROM public.print_issuances WHERE order_id = _id) THEN
    RAISE EXCEPTION 'Use additions and corrections after the first release';
  END IF;

  WITH incoming AS (
    SELECT btrim(row->>'attendee_id') AS attendee_id, btrim(row->>'recipient_name') AS recipient_name, pos
    FROM jsonb_array_elements(_rows) WITH ORDINALITY AS input(row, pos)
  ), existing AS (
    SELECT row, pos FROM jsonb_array_elements(job.roster) WITH ORDINALITY AS old(row, pos)
  ), merged AS (
    SELECT CASE WHEN e.row->>'recipient_name' = i.recipient_name THEN e.row
      ELSE jsonb_build_object('attendee_id', i.attendee_id, 'recipient_name', i.recipient_name,
        'serial_number', 'PRINT-' || upper(replace(gen_random_uuid()::text, '-', '')),
        'verification_token', 'print-' || gen_random_uuid()::text) END AS row,
      CASE WHEN _merge THEN coalesce(e.pos, jsonb_array_length(job.roster) + i.pos) ELSE i.pos END AS pos
    FROM incoming AS i LEFT JOIN existing AS e ON e.row->>'attendee_id' = i.attendee_id
    UNION ALL
    SELECT row, pos FROM existing AS e
    WHERE _merge AND NOT EXISTS (SELECT 1 FROM incoming AS i WHERE i.attendee_id = e.row->>'attendee_id')
  )
  SELECT jsonb_agg(row ORDER BY pos) INTO next_roster FROM merged;
  IF NOT EXISTS (SELECT 1 FROM public.print_issuances WHERE order_id = _id)
    AND jsonb_array_length(next_roster) > 10000 THEN RAISE EXCEPTION 'Initial release limit is 10,000 attendees'; END IF;
  IF next_roster = job.roster THEN RETURN; END IF;

  UPDATE public.print_orders SET roster = next_roster, status = 'draft', revision = revision + 1,
    upload_token = gen_random_uuid() WHERE id = _id;
  UPDATE public.print_proofs SET status = 'superseded'
    WHERE order_id = _id AND status IN ('sent', 'approved') AND released_at IS NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.publish_print_proof(_id uuid, _revision integer, _path text, _signature text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  job public.print_orders := public.print_admin_order(_id, _revision);
  version_number integer;
  changed jsonb;
BEGIN
  IF _revision IS NULL THEN RAISE EXCEPTION 'Order revision required'; END IF;
  IF job.status NOT IN ('draft', 'changes_requested', 'proof_sent') THEN RAISE EXCEPTION 'Order needs a draft proof'; END IF;
  IF _path NOT LIKE job.organization_id::text || '/' || _id::text || '/proof/%'
    OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'print-desk' AND name = _path)
    OR char_length(coalesce(_signature, '')) NOT BETWEEN 20 AND 2048
    OR _signature !~ '^[A-Za-z0-9_.-]+$' THEN RAISE EXCEPTION 'Upload a proof PDF first'; END IF;

  SELECT jsonb_agg(row ORDER BY pos) INTO changed
  FROM jsonb_array_elements(job.roster) WITH ORDINALITY AS inputs(row, pos)
  WHERE NOT EXISTS (SELECT 1 FROM public.print_issuances AS i
    WHERE i.order_id = _id AND i.status = 'active' AND i.verification_token = row->>'verification_token');
  IF changed IS NULL THEN RAISE EXCEPTION 'Add attendees or corrections before sending a proof'; END IF;
  IF jsonb_array_length(changed) > 10000 THEN RAISE EXCEPTION 'Limit a release to 10,000 new certificates'; END IF;
  SELECT coalesce(max(version), 0) + 1 INTO version_number FROM public.print_proofs WHERE order_id = _id;

  UPDATE public.print_proofs SET status = 'superseded' WHERE order_id = _id AND status = 'sent';
  INSERT INTO public.print_proofs (order_id, version, snapshot, print_rows, sample_path, sample_signature, expires_at)
    VALUES (_id, version_number, job.roster, changed, _path, _signature, now() + interval '3 days');
  UPDATE public.print_orders SET status = 'proof_sent', revision = revision + 1 WHERE id = _id;
END;
$$;

CREATE FUNCTION public.commit_print_release(_id uuid, _revision integer, _proof_id uuid, _path text, _actor uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  job public.print_orders;
  proof public.print_proofs;
  account uuid;
  quantity integer;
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

  quantity := jsonb_array_length(proof.print_rows);
  SELECT owner_id INTO STRICT account FROM public.organizations WHERE id = job.organization_id;
  INSERT INTO public.certificate_credit_accounts (account_id) VALUES (account) ON CONFLICT DO NOTHING;
  UPDATE public.certificate_credit_accounts SET balance = balance - quantity
    WHERE account_id = account AND balance >= quantity;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not enough certificate credits' USING ERRCODE = 'PT402'; END IF;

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

CREATE OR REPLACE FUNCTION public.release_print_order(_id uuid, _revision integer, _proof_id uuid, _path text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.commit_print_release(_id, _revision, _proof_id, _path, auth.uid());
$$;

CREATE FUNCTION public.queue_print_generation(_id uuid, _revision integer, _proof_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  job public.print_orders := public.print_admin_order(_id, _revision);
  proof public.print_proofs;
  work_id uuid;
BEGIN
  SELECT * INTO proof FROM public.print_proofs WHERE id = _proof_id AND order_id = _id;
  IF NOT FOUND OR job.revision IS DISTINCT FROM _revision OR job.status <> 'approved'
    OR proof.status <> 'approved' OR proof.released_at IS NOT NULL OR proof.snapshot IS DISTINCT FROM job.roster THEN
    RAISE EXCEPTION 'Generation requires the current approved proof' USING ERRCODE = 'PT409';
  END IF;

  SELECT id INTO work_id FROM public.print_generation_jobs
  WHERE proof_id = _proof_id AND status IN ('queued', 'rendering', 'uploading');
  IF FOUND THEN RETURN work_id; END IF;
  IF public.certificate_credit_balance(job.organization_id) < jsonb_array_length(proof.print_rows) THEN
    RAISE EXCEPTION 'Not enough certificate credits' USING ERRCODE = 'PT402';
  END IF;

  INSERT INTO public.print_generation_jobs AS q (order_id, proof_id, order_revision, requested_by, pages_total)
    VALUES (_id, _proof_id, _revision, auth.uid(), jsonb_array_length(proof.print_rows))
  ON CONFLICT (proof_id) DO UPDATE SET
    status = 'queued', attempts = 0, pages_done = 0, available_at = now(),
    requested_by = excluded.requested_by, order_revision = excluded.order_revision,
    last_error = NULL, lease_token = NULL, lease_until = NULL
  WHERE q.status = 'failed'
  RETURNING id INTO work_id;
  IF work_id IS NULL THEN RAISE EXCEPTION 'Generation job unavailable' USING ERRCODE = 'PT409'; END IF;
  RETURN work_id;
END;
$$;

CREATE FUNCTION public.get_print_generation(_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('id', q.id, 'proof_id', q.proof_id, 'status', q.status,
    'pages_done', q.pages_done, 'pages_total', q.pages_total, 'attempts', q.attempts, 'last_error', q.last_error)
  FROM public.print_generation_jobs AS q
  JOIN public.print_orders AS o ON o.id = q.order_id
  WHERE q.order_id = _id AND public.is_org_member(auth.uid(), o.organization_id)
  ORDER BY q.created_at DESC LIMIT 1;
$$;

CREATE FUNCTION public.cancel_superseded_print_generation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.print_generation_jobs SET status = 'cancelled', last_error = 'approval',
    lease_token = NULL, lease_until = NULL
  WHERE order_id = NEW.id AND order_revision <> NEW.revision
    AND status IN ('queued', 'rendering', 'uploading', 'failed');
  RETURN NEW;
END;
$$;
CREATE TRIGGER cancel_superseded_print_generation AFTER UPDATE OF revision ON public.print_orders
FOR EACH ROW WHEN (OLD.revision <> NEW.revision) EXECUTE FUNCTION public.cancel_superseded_print_generation();

CREATE FUNCTION public.claim_print_generation()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE work public.print_generation_jobs;
BEGIN
  -- A dead worker can be replaced. Limit repeat work after interrupted leases.
  UPDATE public.print_generation_jobs SET status = 'failed', last_error = 'interrupted',
    lease_token = NULL, lease_until = NULL
  WHERE status IN ('rendering', 'uploading') AND lease_until <= now() AND attempts >= 3;

  WITH next_job AS (
    SELECT id FROM public.print_generation_jobs
    WHERE attempts < 3 AND (
      (status = 'queued' AND available_at <= now())
      OR (status IN ('rendering', 'uploading') AND lease_until <= now())
    )
    ORDER BY available_at, created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
  )
  UPDATE public.print_generation_jobs AS q SET status = 'rendering', attempts = q.attempts + 1,
    pages_done = 0, lease_token = gen_random_uuid(), lease_until = now() + interval '2 minutes'
  FROM next_job WHERE q.id = next_job.id RETURNING q.* INTO work;
  IF NOT FOUND THEN RETURN NULL; END IF;

  RETURN (
    SELECT jsonb_build_object('id', work.id, 'lease_token', work.lease_token,
      'press_path', o.organization_id::text || '/' || o.id::text || '/press/' || work.id::text || '/' || work.lease_token::text || '.pdf',
      'order', jsonb_build_object('artwork_path', o.artwork_path, 'paper', o.paper,
        'event_name', o.event_name, 'title', o.title, 'name_y', o.name_y, 'name_size', o.name_size,
        'name_color', o.name_color, 'safe_mm', o.safe_mm),
      'rows', p.print_rows)
    FROM public.print_orders AS o JOIN public.print_proofs AS p ON p.order_id = o.id
    WHERE o.id = work.order_id AND p.id = work.proof_id
  );
END;
$$;

CREATE FUNCTION public.update_print_generation(_job_id uuid, _lease_token uuid, _pages integer, _uploading boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.print_generation_jobs SET pages_done = greatest(pages_done, least(pages_total, _pages)),
    status = CASE WHEN _uploading OR status = 'uploading' THEN 'uploading' ELSE 'rendering' END,
    lease_until = now() + interval '2 minutes'
  WHERE id = _job_id AND lease_token = _lease_token AND lease_until > now()
    AND status IN ('rendering', 'uploading');
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.fail_print_generation(_job_id uuid, _lease_token uuid, _reason text, _retry boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.print_generation_jobs SET
    status = CASE WHEN _retry AND attempts < 3 THEN 'queued' ELSE 'failed' END,
    available_at = now() + make_interval(secs => attempts * 15),
    last_error = _reason, lease_token = NULL, lease_until = NULL
  WHERE id = _job_id AND lease_token = _lease_token AND lease_until > now()
    AND status IN ('rendering', 'uploading');
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.finish_print_generation(_job_id uuid, _lease_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  work public.print_generation_jobs;
  job public.print_orders;
  output_path text;
BEGIN
  SELECT * INTO work FROM public.print_generation_jobs WHERE id = _job_id;
  IF NOT FOUND THEN RETURN false; END IF;
  -- Order mutations and release share this lock order.
  SELECT * INTO job FROM public.print_orders WHERE id = work.order_id FOR UPDATE;
  SELECT * INTO work FROM public.print_generation_jobs WHERE id = _job_id FOR UPDATE;
  output_path := job.organization_id::text || '/' || job.id::text
    || '/press/' || work.id::text || '/' || _lease_token::text || '.pdf';

  IF work.status = 'succeeded' THEN RETURN work.press_path = output_path; END IF;
  IF work.status <> 'uploading' OR work.lease_token IS DISTINCT FROM _lease_token OR work.lease_until <= now() THEN
    RETURN false;
  END IF;
  IF job.revision <> work.order_revision OR job.status <> 'approved'
    OR NOT public.is_org_admin(work.requested_by, job.organization_id) THEN
    UPDATE public.print_generation_jobs SET status = 'cancelled', last_error = 'approval',
      lease_token = NULL, lease_until = NULL WHERE id = _job_id;
    RETURN false;
  END IF;

  -- The following release updates the order revision. Mark this job before
  -- the trigger runs, within the same transaction as issuing certificates.
  UPDATE public.print_generation_jobs SET status = 'succeeded', press_path = output_path,
    pages_done = pages_total, last_error = NULL, lease_token = NULL, lease_until = NULL WHERE id = _job_id;
  PERFORM public.commit_print_release(job.id, work.order_revision, work.proof_id, output_path, work.requested_by);
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION
  public.commit_print_release(uuid, integer, uuid, text, uuid),
  public.queue_print_generation(uuid, integer, uuid), public.get_print_generation(uuid),
  public.cancel_superseded_print_generation(), public.claim_print_generation(),
  public.update_print_generation(uuid, uuid, integer, boolean),
  public.fail_print_generation(uuid, uuid, text, boolean), public.finish_print_generation(uuid, uuid)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.queue_print_generation(uuid, integer, uuid), public.get_print_generation(uuid)
TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_print_generation(), public.update_print_generation(uuid, uuid, integer, boolean),
  public.fail_print_generation(uuid, uuid, text, boolean), public.finish_print_generation(uuid, uuid)
TO service_role;
