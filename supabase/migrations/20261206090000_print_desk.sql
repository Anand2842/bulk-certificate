-- Print Desk order data is private. Public access is scoped to expiring proof
-- links, submission links, and one issued certificate at a time.
CREATE TABLE public.print_orders (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  event_name text NOT NULL CHECK (char_length(event_name) BETWEEN 1 AND 160),
  organizer text NOT NULL CHECK (char_length(organizer) BETWEEN 1 AND 160),
  vendor_name text NOT NULL CHECK (char_length(vendor_name) BETWEEN 1 AND 160),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  event_date date NOT NULL,
  due_date date NOT NULL,
  paper text NOT NULL CHECK (paper IN ('a4', 'letter')),
  stock text NOT NULL CHECK (char_length(stock) <= 160),
  quote text NOT NULL CHECK (char_length(quote) <= 160),
  artwork_path text NOT NULL,
  safe_mm integer NOT NULL CHECK (safe_mm BETWEEN 5 AND 25),
  name_y integer NOT NULL CHECK (name_y BETWEEN 15 AND 80),
  name_size integer NOT NULL CHECK (name_size BETWEEN 14 AND 72),
  name_color text NOT NULL CHECK (name_color ~ '^#[0-9a-fA-F]{6}$'),
  minimal boolean NOT NULL DEFAULT false,
  vendor_line boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN (
    'draft', 'proof_sent', 'changes_requested', 'approved', 'print_ready', 'printed', 'delivered', 'closed'
  )),
  roster jsonb NOT NULL DEFAULT '[]',
  upload_token uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  revision integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.print_proofs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.print_orders(id) ON DELETE CASCADE,
  version integer NOT NULL,
  token uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'changes_requested', 'approved', 'superseded')),
  snapshot jsonb NOT NULL,
  print_rows jsonb NOT NULL,
  sample_path text NOT NULL,
  sample_signature text NOT NULL,
  expires_at timestamptz NOT NULL,
  note text,
  approved_at timestamptz,
  press_path text,
  released_at timestamptz,
  UNIQUE (order_id, version)
);

CREATE TABLE public.print_issuances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.print_orders(id) ON DELETE CASCADE,
  proof_id uuid NOT NULL REFERENCES public.print_proofs(id) ON DELETE CASCADE,
  page_index integer NOT NULL CHECK (page_index >= 0),
  attendee_id text NOT NULL,
  recipient_name text NOT NULL,
  serial_number text NOT NULL UNIQUE,
  verification_token text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'reissued', 'revoked')),
  issued_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.print_reprints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issuance_id uuid NOT NULL REFERENCES public.print_issuances(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 240),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX print_orders_org_idx ON public.print_orders(organization_id, updated_at DESC);
CREATE UNIQUE INDEX print_issuances_active_idx ON public.print_issuances(order_id, attendee_id) WHERE status = 'active';
CREATE INDEX print_reprints_issuance_idx ON public.print_reprints(issuance_id);

ALTER TABLE public.print_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.print_proofs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.print_issuances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.print_reprints ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.print_orders, public.print_proofs, public.print_issuances, public.print_reprints FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.certificates FROM PUBLIC, anon;
CREATE TRIGGER print_order_updated BEFORE UPDATE ON public.print_orders
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER charge_print_certificate_credit
BEFORE INSERT ON public.print_issuances
FOR EACH ROW EXECUTE FUNCTION public.charge_certificate_credit();

INSERT INTO storage.buckets (id, name, public) VALUES ('print-desk', 'print-desk', false);
CREATE POLICY "Print members read files" ON storage.objects FOR SELECT TO authenticated
USING (CASE WHEN bucket_id = 'print-desk' AND split_part(name, '/', 1) ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  THEN public.is_org_member(auth.uid(), split_part(name, '/', 1)::uuid) ELSE false END);
CREATE POLICY "Print admins add files" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (CASE WHEN bucket_id = 'print-desk' AND split_part(name, '/', 1) ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  THEN public.is_org_admin(auth.uid(), split_part(name, '/', 1)::uuid) ELSE false END);

-- Keep legacy certificate downloads available to their own workspace.
UPDATE storage.buckets SET public = false WHERE id = 'generated-certificates';
DROP POLICY IF EXISTS "Anyone can view generated certificates" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated can upload generated certificates" ON storage.objects;
CREATE POLICY "Workspace members read legacy PDFs" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'generated-certificates' AND EXISTS (
  SELECT 1 FROM public.certificates AS c
  WHERE split_part(split_part(c.pdf_url, '/storage/v1/object/public/generated-certificates/', 2), '?', 1) = storage.objects.name
    AND public.is_org_member(auth.uid(), c.organization_id)
));

CREATE FUNCTION public.print_admin_order(_id uuid, _revision integer DEFAULT NULL)
RETURNS public.print_orders
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE job public.print_orders;
BEGIN
  SELECT * INTO job FROM public.print_orders WHERE id = _id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_org_admin(auth.uid(), job.organization_id) THEN
    RAISE EXCEPTION 'Print order unavailable' USING ERRCODE = '42501';
  END IF;
  IF _revision IS NOT NULL AND job.revision <> _revision THEN
    RAISE EXCEPTION 'Order changed. Reload before continuing.' USING ERRCODE = 'PT409';
  END IF;
  RETURN job;
END;
$$;

CREATE FUNCTION public.list_print_orders(_organization_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(
    (to_jsonb(o) - 'roster' - 'upload_token') || jsonb_build_object('quantity', jsonb_array_length(o.roster))
    ORDER BY o.updated_at DESC
  ), '[]')
  FROM public.print_orders AS o
  WHERE o.organization_id = _organization_id AND public.is_org_member(auth.uid(), _organization_id);
$$;

CREATE FUNCTION public.get_print_order(_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('order', to_jsonb(o), 'vendor', o.vendor_name,
    'balance', public.certificate_credit_balance(o.organization_id),
    'can_manage', public.is_org_admin(auth.uid(), o.organization_id),
    'proofs', coalesce((
      SELECT jsonb_agg(to_jsonb(p) - 'sample_signature' - 'snapshot' ORDER BY p.version DESC)
      FROM public.print_proofs AS p WHERE p.order_id = o.id
    ), '[]'),
    'print_rows', coalesce((
      SELECT p.print_rows FROM public.print_proofs AS p
      WHERE p.order_id = o.id ORDER BY p.version DESC LIMIT 1
    ), '[]'),
    'issued', coalesce((
      SELECT jsonb_agg(to_jsonb(i) || jsonb_build_object('press_path', p.press_path, 'reprints',
        (SELECT count(*) FROM public.print_reprints AS r WHERE r.issuance_id = i.id))
        ORDER BY i.issued_at DESC, i.page_index)
      FROM public.print_issuances AS i JOIN public.print_proofs AS p ON p.id = i.proof_id
      WHERE i.order_id = o.id AND i.status = 'active'
    ), '[]'))
  FROM public.print_orders AS o JOIN public.organizations AS w ON w.id = o.organization_id
  WHERE o.id = _id AND public.is_org_member(auth.uid(), o.organization_id);
$$;

CREATE FUNCTION public.save_print_order(_id uuid, _organization_id uuid, _revision integer, _details jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  job public.print_orders;
  details public.print_orders;
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN
    RAISE EXCEPTION 'Print order unavailable' USING ERRCODE = '42501';
  END IF;
  details := jsonb_populate_record(NULL::public.print_orders, _details);
  details.vendor_name := coalesce(nullif(btrim(details.vendor_name), ''), (
    SELECT name FROM public.organizations WHERE id = _organization_id
  ));
  IF details.artwork_path NOT LIKE _organization_id::text || '/' || _id::text || '/artwork/%'
    OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'print-desk' AND name = details.artwork_path) THEN
    RAISE EXCEPTION 'Upload artwork before saving';
  END IF;

  IF EXISTS (SELECT 1 FROM public.print_orders WHERE id = _id) THEN
    IF _revision IS NULL THEN RAISE EXCEPTION 'Order revision required'; END IF;
    job := public.print_admin_order(_id, _revision);
    IF job.organization_id <> _organization_id OR job.status IN ('delivered', 'closed')
      OR EXISTS (SELECT 1 FROM public.print_issuances WHERE order_id = _id) THEN
      RAISE EXCEPTION 'Artwork and event details are locked after print release';
    END IF;
    UPDATE public.print_orders SET event_name = details.event_name, organizer = details.organizer,
      vendor_name = details.vendor_name, title = details.title,
      event_date = details.event_date, due_date = details.due_date, paper = details.paper, stock = details.stock,
      quote = details.quote, artwork_path = details.artwork_path, safe_mm = details.safe_mm, name_y = details.name_y,
      name_size = details.name_size, name_color = details.name_color, minimal = details.minimal,
      vendor_line = details.vendor_line, status = 'draft', revision = revision + 1 WHERE id = _id;
    UPDATE public.print_proofs SET status = 'superseded' WHERE order_id = _id AND status IN ('sent', 'approved');
  ELSE
    INSERT INTO public.print_orders (
      id, organization_id, created_by, event_name, organizer, vendor_name, title, event_date, due_date, paper, stock,
      quote, artwork_path, safe_mm, name_y, name_size, name_color, minimal, vendor_line
    ) VALUES (
      _id, _organization_id, auth.uid(), details.event_name, details.organizer, details.vendor_name, details.title,
      details.event_date, details.due_date, details.paper, details.stock, details.quote,
      details.artwork_path, details.safe_mm, details.name_y, details.name_size, details.name_color,
      details.minimal, details.vendor_line
    );
  END IF;
  RETURN _id;
END;
$$;

-- Keep a prior identity when its printed name is unchanged. Corrections get
-- new serials and QR tokens. The old certificate stays valid until release.
CREATE FUNCTION public.save_print_roster(_id uuid, _revision integer, _rows jsonb, _merge boolean, _upload_token uuid DEFAULT NULL)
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
  IF _rows IS NULL OR jsonb_typeof(_rows) <> 'array' OR jsonb_array_length(_rows) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'Provide 1 to 1,000 attendees';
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
    AND jsonb_array_length(next_roster) > 1000 THEN RAISE EXCEPTION 'Initial release limit is 1,000 attendees'; END IF;
  IF next_roster = job.roster THEN RETURN; END IF;

  UPDATE public.print_orders SET roster = next_roster, status = 'draft', revision = revision + 1,
    upload_token = gen_random_uuid() WHERE id = _id;
  UPDATE public.print_proofs SET status = 'superseded'
    WHERE order_id = _id AND status IN ('sent', 'approved') AND released_at IS NULL;
END;
$$;

CREATE FUNCTION public.get_print_upload(_id uuid, _token uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('event_name', o.event_name, 'vendor', o.vendor_name, 'revision', o.revision)
  FROM public.print_orders AS o
  WHERE o.id = _id AND o.upload_token = _token AND o.status = 'draft' AND jsonb_array_length(o.roster) = 0;
$$;

CREATE FUNCTION public.publish_print_proof(_id uuid, _revision integer, _path text, _signature text)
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
  IF jsonb_array_length(changed) > 1000 THEN RAISE EXCEPTION 'Limit a release to 1,000 new certificates'; END IF;
  SELECT coalesce(max(version), 0) + 1 INTO version_number FROM public.print_proofs WHERE order_id = _id;

  UPDATE public.print_proofs SET status = 'superseded' WHERE order_id = _id AND status = 'sent';
  INSERT INTO public.print_proofs (order_id, version, snapshot, print_rows, sample_path, sample_signature, expires_at)
    VALUES (_id, version_number, job.roster, changed, _path, _signature, now() + interval '3 days');
  UPDATE public.print_orders SET status = 'proof_sent', revision = revision + 1 WHERE id = _id;
END;
$$;

CREATE FUNCTION public.get_print_proof(_token uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('vendor', o.vendor_name, 'logo', w.logo_url, 'event_name', o.event_name,
    'organizer', o.organizer, 'title', o.title, 'version', p.version, 'status', p.status, 'note', p.note,
    'sample_path', p.sample_path, 'sample_signature', p.sample_signature,
    'roster', (SELECT jsonb_agg(jsonb_build_object('recipient_name', row->>'recipient_name',
      'serial_number', row->>'serial_number') ORDER BY pos)
      FROM jsonb_array_elements(p.snapshot) WITH ORDINALITY AS rows(row, pos)))
  FROM public.print_proofs AS p
  JOIN public.print_orders AS o ON o.id = p.order_id
  JOIN public.organizations AS w ON w.id = o.organization_id
  WHERE p.token = _token AND p.expires_at > now() AND p.status <> 'superseded';
$$;

CREATE FUNCTION public.respond_print_proof(_token uuid, _approved boolean, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE proof public.print_proofs;
DECLARE order_status text;
BEGIN
  SELECT * INTO proof FROM public.print_proofs WHERE token = _token AND expires_at > now();
  IF NOT FOUND THEN RAISE EXCEPTION 'Proof link expired or unavailable'; END IF;
  SELECT status INTO order_status FROM public.print_orders WHERE id = proof.order_id FOR UPDATE;
  IF order_status <> 'proof_sent' OR NOT EXISTS (
    SELECT 1 FROM public.print_proofs WHERE id = proof.id AND status = 'sent'
  ) THEN RAISE EXCEPTION 'This proof has already been answered or replaced'; END IF;
  IF _approved IS NULL OR char_length(coalesce(_note, '')) > 1000
    OR (NOT _approved AND coalesce(btrim(_note), '') = '') THEN RAISE EXCEPTION 'Enter a short change request'; END IF;
  UPDATE public.print_proofs SET status = CASE WHEN _approved THEN 'approved' ELSE 'changes_requested' END,
    note = nullif(btrim(_note), ''), approved_at = CASE WHEN _approved THEN now() END WHERE id = proof.id;
  UPDATE public.print_orders SET status = CASE WHEN _approved THEN 'approved' ELSE 'changes_requested' END,
    revision = revision + 1 WHERE id = proof.order_id;
END;
$$;

CREATE FUNCTION public.release_print_order(_id uuid, _revision integer, _proof_id uuid, _path text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  job public.print_orders := public.print_admin_order(_id);
  proof public.print_proofs;
BEGIN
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

  UPDATE public.print_issuances AS i SET status = 'reissued'
    WHERE i.order_id = _id AND i.status = 'active' AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(proof.print_rows) AS r WHERE r->>'attendee_id' = i.attendee_id
    );
  INSERT INTO public.print_issuances (organization_id, order_id, proof_id, page_index,
    attendee_id, recipient_name, serial_number, verification_token)
    SELECT job.organization_id, _id, proof.id, (pos - 1)::integer,
      row->>'attendee_id', row->>'recipient_name', row->>'serial_number', row->>'verification_token'
    FROM jsonb_array_elements(proof.print_rows) WITH ORDINALITY AS rows(row, pos);
  UPDATE public.print_proofs SET press_path = _path, released_at = now() WHERE id = proof.id;
  UPDATE public.print_orders SET status = 'print_ready', revision = revision + 1 WHERE id = _id;
END;
$$;

CREATE FUNCTION public.advance_print_order(_id uuid, _revision integer, _status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE job public.print_orders := public.print_admin_order(_id, _revision);
BEGIN
  IF _revision IS NULL OR _status IS NULL OR _status IS DISTINCT FROM (CASE job.status
    WHEN 'print_ready' THEN 'printed' WHEN 'printed' THEN 'delivered' WHEN 'delivered' THEN 'closed' END) THEN
    RAISE EXCEPTION 'Invalid print status';
  END IF;
  UPDATE public.print_orders SET status = _status, revision = revision + 1 WHERE id = _id;
END;
$$;

CREATE FUNCTION public.record_print_reprint(_id uuid, _issuance_id uuid, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.print_admin_order(_id);
  IF NOT EXISTS (SELECT 1 FROM public.print_issuances
    WHERE id = _issuance_id AND order_id = _id AND status = 'active') THEN RAISE EXCEPTION 'Certificate is unavailable'; END IF;
  INSERT INTO public.print_reprints(issuance_id, created_by, reason) VALUES (_issuance_id, auth.uid(), btrim(_reason));
END;
$$;

CREATE FUNCTION public.verify_print_certificate(_token text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('id', i.id, 'serial_number', i.serial_number,
    'recipient_name', CASE WHEN o.minimal THEN '' ELSE i.recipient_name END,
    'status', i.status, 'issued_at', i.issued_at, 'organization_id', i.organization_id,
    'recipient_data', jsonb_build_object('certificate_title', o.title, 'event', o.event_name,
      'event_date', o.event_date::text) || CASE WHEN o.vendor_line THEN jsonb_build_object('printed_by', o.vendor_name) ELSE '{}'::jsonb END,
    'branding', jsonb_build_object('org_name', o.organizer, 'org_logo_url', w.logo_url))
  FROM public.print_issuances AS i
  JOIN public.print_orders AS o ON o.id = i.order_id
  JOIN public.organizations AS w ON w.id = i.organization_id
  WHERE i.verification_token = _token OR i.serial_number = _token
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION
  public.print_admin_order(uuid, integer),
  public.list_print_orders(uuid), public.get_print_order(uuid),
  public.save_print_order(uuid, uuid, integer, jsonb),
  public.save_print_roster(uuid, integer, jsonb, boolean, uuid),
  public.get_print_upload(uuid, uuid), public.publish_print_proof(uuid, integer, text, text),
  public.get_print_proof(uuid), public.respond_print_proof(uuid, boolean, text),
  public.release_print_order(uuid, integer, uuid, text), public.advance_print_order(uuid, integer, text),
  public.record_print_reprint(uuid, uuid, text), public.verify_print_certificate(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.list_print_orders(uuid), public.get_print_order(uuid),
  public.save_print_order(uuid, uuid, integer, jsonb), public.publish_print_proof(uuid, integer, text, text),
  public.release_print_order(uuid, integer, uuid, text), public.advance_print_order(uuid, integer, text),
  public.record_print_reprint(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION
  public.save_print_roster(uuid, integer, jsonb, boolean, uuid), public.get_print_upload(uuid, uuid),
  public.get_print_proof(uuid), public.respond_print_proof(uuid, boolean, text), public.verify_print_certificate(text)
  TO anon, authenticated;

