-- Print Desk files that can be made again from the artwork and the saved names no longer
-- need storage. Nothing under a day old qualifies, so uploads in progress are left alone.
CREATE INDEX print_orders_artwork_idx ON public.print_orders(artwork_path);
CREATE INDEX print_proofs_sample_idx ON public.print_proofs(sample_path);
CREATE INDEX print_proofs_press_idx ON public.print_proofs(press_path);

CREATE FUNCTION public.print_file_unneeded(_name text, _created_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT _created_at < now() - interval '1 day' AND CASE split_part(_name, '/', 3)
    -- Artwork that was replaced before release.
    WHEN 'artwork' THEN NOT EXISTS (SELECT 1 FROM public.print_orders AS o WHERE o.artwork_path = _name)
    -- Samples stay while their link works, or while they are the latest unreleased proof.
    WHEN 'proof' THEN NOT EXISTS (
      SELECT 1 FROM public.print_proofs AS p
      WHERE p.sample_path = _name AND p.status <> 'superseded' AND (p.expires_at > now() OR (
        p.released_at IS NULL AND p.version = (SELECT max(n.version) FROM public.print_proofs AS n WHERE n.order_id = p.order_id)
      ))
    )
    -- Press files stay until 30 days after the order closes. A closed order is never updated again.
    -- PDF/X-4 exports cannot be made again on a device, so they stay.
    WHEN 'press' THEN split_part(_name, '/', 4) <> 'pdfx' AND NOT EXISTS (
      SELECT 1 FROM public.print_proofs AS p JOIN public.print_orders AS o ON o.id = p.order_id
      WHERE p.press_path = _name AND (o.status <> 'closed' OR o.updated_at > now() - interval '30 days')
    ) AND NOT EXISTS (
      SELECT 1 FROM public.print_press_exports AS x
      WHERE x.source_path = _name AND x.status IN ('queued', 'rendering', 'uploading')
    )
    ELSE false
  END;
$$;

CREATE FUNCTION public.list_unneeded_print_files(_organization_id uuid)
RETURNS SETOF text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT f.name FROM storage.objects AS f
  WHERE public.is_org_admin(auth.uid(), _organization_id)
    AND f.bucket_id = 'print-desk' AND f.name LIKE _organization_id::text || '/%'
    AND public.print_file_unneeded(f.name, f.created_at)
  LIMIT 200;
$$;

REVOKE ALL ON FUNCTION public.print_file_unneeded(text, timestamptz), public.list_unneeded_print_files(uuid)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.print_file_unneeded(text, timestamptz), public.list_unneeded_print_files(uuid) TO authenticated;

-- Admins can delete only the files the rule above allows.
CREATE POLICY "Print admins clear unneeded files" ON storage.objects FOR DELETE TO authenticated
USING (CASE WHEN bucket_id = 'print-desk' AND split_part(name, '/', 1) ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  THEN public.is_org_admin(auth.uid(), split_part(name, '/', 1)::uuid) AND public.print_file_unneeded(name, created_at)
  ELSE false END);
