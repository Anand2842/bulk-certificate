-- A download link for one batch, for a board or a client. It ends, can have a password, and counts its downloads. Growth and above, and off until the export_links switch is on.
CREATE TABLE public.export_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL REFERENCES public.certificate_batches(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE, -- the link itself is shown once and never kept
  password_hash text,
  wrong_tries integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  ends_at timestamptz NOT NULL,
  downloads integer NOT NULL DEFAULT 0,
  last_download_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX export_links_batch_idx ON public.export_links(batch_id, created_at DESC);
CREATE INDEX export_links_organization_idx ON public.export_links(organization_id);
ALTER TABLE public.export_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.export_links FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.create_export_link(_batch_id uuid, _days integer, _password text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  organization uuid := (SELECT b.organization_id FROM public.certificate_batches AS b WHERE b.id = _batch_id);
  made text := public.random_secret();
BEGIN
  IF organization IS NULL OR NOT public.is_org_admin(auth.uid(), organization) THEN RAISE EXCEPTION 'Batch unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.require_feature('export_links');
  IF NOT public.has_growth_plan(organization) THEN RAISE EXCEPTION 'Download links come with the Growth plan' USING ERRCODE = 'PT403'; END IF;
  IF _days IS NULL OR _days NOT BETWEEN 1 AND 30 THEN RAISE EXCEPTION 'Choose between 1 and 30 days' USING ERRCODE = 'PT400'; END IF;
  IF _password IS NOT NULL AND char_length(_password) NOT BETWEEN 8 AND 72 THEN RAISE EXCEPTION 'Use a password of at least 8 characters' USING ERRCODE = 'PT400'; END IF;
  -- The first certificates were saved as private files, which a visitor cannot open.
  IF EXISTS (SELECT 1 FROM public.certificates AS c WHERE c.batch_id = _batch_id AND c.pdf_url IS NOT NULL) THEN
    RAISE EXCEPTION 'This older batch can only be downloaded while signed in' USING ERRCODE = 'PT409';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.certificates AS c WHERE c.batch_id = _batch_id AND c.status = 'active') THEN
    RAISE EXCEPTION 'This batch has no valid certificates' USING ERRCODE = 'PT409';
  END IF;
  IF (SELECT count(*) FROM public.export_links AS l WHERE l.batch_id = _batch_id AND l.ends_at > now()) >= 10 THEN
    RAISE EXCEPTION 'This batch has ten links. End one first.' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public.export_links (organization_id, batch_id, token_hash, password_hash, ends_at, created_by)
  VALUES (organization, _batch_id, encode(sha256(convert_to(made, 'UTF8')), 'hex'),
    CASE WHEN _password IS NOT NULL THEN extensions.crypt(_password, extensions.gen_salt('bf', 10)) END, now() + make_interval(days => _days), auth.uid());
  RETURN made;
END;
$$;
CREATE FUNCTION public.list_export_links(_batch_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT jsonb_agg(jsonb_build_object('id', l.id, 'created_at', l.created_at, 'ends_at', l.ends_at, 'password', l.password_hash IS NOT NULL,
    'downloads', l.downloads, 'last_download_at', l.last_download_at) ORDER BY l.created_at DESC)
    FROM public.export_links AS l WHERE l.batch_id = b.id AND l.ends_at > now() - interval '90 days'), '[]'::jsonb)
  FROM public.certificate_batches AS b WHERE b.id = _batch_id AND public.is_org_admin(auth.uid(), b.organization_id);
$$;
-- Works on any plan, so a link never outlives a downgrade against someone's wish.
CREATE FUNCTION public.end_export_link(_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.export_links AS l SET ends_at = least(l.ends_at, now()) WHERE l.id = _id AND public.is_org_admin(auth.uid(), l.organization_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Link unavailable' USING ERRCODE = '42501'; END IF;
END;
$$;

-- What a visitor sees before downloading. An ended link and an unknown one look the same.
CREATE FUNCTION public.get_export_link(_token text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('org_name', o.name, 'show_qertiva', NOT public.has_growth_plan(o.id), 'needs_password', l.password_hash IS NOT NULL, 'ends_at', l.ends_at,
    -- The batch's name and size are part of what the password protects.
    'batch', CASE WHEN l.password_hash IS NULL THEN b.name END,
    'total', CASE WHEN l.password_hash IS NULL THEN (SELECT count(*) FROM public.certificates AS c WHERE c.batch_id = l.batch_id AND c.status = 'active') END)
  FROM public.export_links AS l JOIN public.organizations AS o ON o.id = l.organization_id JOIN public.certificate_batches AS b ON b.id = l.batch_id
  WHERE l.token_hash = encode(sha256(convert_to(_token, 'UTF8')), 'hex') AND l.ends_at > now() AND public.feature_on('export_links');
$$;
-- One page of 500 certificates with the designs to draw them. Contact details are never included.
CREATE FUNCTION public.open_export_link(_token text, _password text DEFAULT NULL, _skip integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE link public.export_links;
BEGIN
  IF NOT public.feature_on('export_links') THEN RETURN jsonb_build_object('problem', 'ended'); END IF;
  SELECT * INTO link FROM public.export_links AS l WHERE l.token_hash = encode(sha256(convert_to(_token, 'UTF8')), 'hex') AND l.ends_at > now() FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('problem', 'ended'); END IF;
  IF link.password_hash IS NOT NULL THEN
    IF link.locked_until > now() THEN RETURN jsonb_build_object('problem', 'locked'); END IF;
    -- Returned, not raised: an error would undo the count of wrong tries.
    IF _password IS NULL OR extensions.crypt(left(_password, 72), link.password_hash) <> link.password_hash THEN
      UPDATE public.export_links SET wrong_tries = CASE WHEN wrong_tries >= 9 THEN 0 ELSE wrong_tries + 1 END,
        locked_until = CASE WHEN wrong_tries >= 9 THEN now() + interval '15 minutes' END WHERE id = link.id;
      RETURN jsonb_build_object('problem', 'password');
    END IF;
  END IF;
  UPDATE public.export_links SET wrong_tries = 0, locked_until = NULL,
    downloads = downloads + CASE WHEN _skip = 0 THEN 1 ELSE 0 END, last_download_at = CASE WHEN _skip = 0 THEN now() ELSE last_download_at END WHERE id = link.id;
  RETURN jsonb_build_object(
    'batch', (SELECT b.name FROM public.certificate_batches AS b WHERE b.id = link.batch_id),
    'total', (SELECT count(*) FROM public.certificates AS c WHERE c.batch_id = link.batch_id AND c.status = 'active'),
    'designs', CASE WHEN _skip = 0 THEN (SELECT jsonb_object_agg(d.template_id, d.render_config) FROM public.certificate_batch_designs AS d WHERE d.batch_id = link.batch_id) END,
    'certificates', (SELECT coalesce(jsonb_agg(p.item ORDER BY p.created_at, p.id), '[]'::jsonb) FROM (
      SELECT c.created_at, c.id, jsonb_build_object('batch_id', c.batch_id, 'template_id', c.template_id, 'serial_number', c.serial_number, 'recipient_name', c.recipient_name,
        'recipient_data', c.recipient_data, 'verification_token', c.verification_token, 'pdf_url', NULL) AS item
      FROM public.certificates AS c WHERE c.batch_id = link.batch_id AND c.status = 'active' ORDER BY c.created_at, c.id OFFSET greatest(_skip, 0) LIMIT 500) AS p));
END;
$$;

REVOKE ALL ON FUNCTION public.create_export_link(uuid, integer, text), public.list_export_links(uuid), public.end_export_link(uuid), public.get_export_link(text),
  public.open_export_link(text, text, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_export_link(uuid, integer, text), public.list_export_links(uuid), public.end_export_link(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_export_link(text), public.open_export_link(text, text, integer) TO anon, authenticated;
