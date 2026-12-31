-- Pages behind the certificate: a marksheet, a completion record, a letter or a report. They are part of the
-- batch's saved design, so the certificate's own code verifies them and every download draws them again.
-- Their values are in recipient_data. The verification page shows only the ones the issuer marks public.
CREATE FUNCTION public.check_extra_pages()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  pages jsonb := NEW.render_config->'pages';
  organization uuid;
  most integer;
BEGIN
  IF pages IS NULL OR pages = '[]'::jsonb THEN RETURN NEW; END IF;
  IF jsonb_typeof(pages) <> 'array' OR length(pages::text) > 60000 OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(pages) = 'array' THEN pages ELSE '[]' END) AS p(page)
    WHERE jsonb_typeof(p.page) IS DISTINCT FROM 'object'
      OR coalesce(p.page->>'kind', '') NOT IN ('marksheet', 'completion', 'internship', 'assessment')
      OR length(coalesce(p.page->>'title', '')) NOT BETWEEN 1 AND 80
      OR jsonb_typeof(p.page->'subjects') IS DISTINCT FROM 'array' OR jsonb_typeof(p.page->'details') IS DISTINCT FROM 'array'
  ) THEN
    RAISE EXCEPTION 'Check the extra pages and try again' USING ERRCODE = 'PT400';
  END IF;
  SELECT b.organization_id INTO STRICT organization FROM public.certificate_batches AS b WHERE b.id = NEW.batch_id;

  -- Reissuing one certificate keeps the pages it already had, whatever has changed since.
  IF EXISTS (
    SELECT 1 FROM public.certificate_batch_designs AS d JOIN public.certificate_batches AS b ON b.id = d.batch_id
    WHERE b.organization_id = organization AND d.template_id = NEW.template_id
      AND d.render_config - 'issueDate' - 'showQertiva' = NEW.render_config - 'issueDate' - 'showQertiva'
  ) AND (SELECT b.total_count = 1 FROM public.certificate_batches AS b WHERE b.id = NEW.batch_id) THEN
    RETURN NEW;
  END IF;

  PERFORM public.require_feature('extra_pages');
  most := CASE public.organization_plan(organization) WHEN 'growth' THEN 1 WHEN 'institute' THEN 10 WHEN 'enterprise' THEN 10 ELSE 0 END;
  IF most = 0 THEN RAISE EXCEPTION 'Extra pages come with the Growth plan' USING ERRCODE = 'PT403'; END IF;
  IF jsonb_array_length(pages) > most THEN
    RAISE EXCEPTION 'Your plan includes % extra %', most, CASE WHEN most = 1 THEN 'page. The Institute plan includes 10' ELSE 'pages' END USING ERRCODE = 'PT403';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER check_extra_pages BEFORE INSERT OR UPDATE OF render_config ON public.certificate_batch_designs
FOR EACH ROW EXECUTE FUNCTION public.check_extra_pages();
REVOKE ALL ON FUNCTION public.check_extra_pages() FROM PUBLIC, anon, authenticated, service_role;
