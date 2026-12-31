-- What issuers think of Qertiva, and whether their words may be published. Nothing may be published without
-- a permission that names the speaker and the places, and it ends after six months or when they withdraw it.
INSERT INTO public.feature_switches (name, what) VALUES ('feedback', 'Ask issuers how a batch went, and for permission to quote them');

CREATE TABLE public.issuer_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  score smallint NOT NULL CHECK (score BETWEEN 0 AND 10),
  words text NOT NULL DEFAULT '' CHECK (length(words) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  speaker text CHECK (length(speaker) BETWEEN 2 AND 120),
  places text[] NOT NULL DEFAULT '{}' CHECK (places <@ ARRAY['website', 'linkedin', 'instagram', 'sales']),
  logo boolean NOT NULL DEFAULT false,
  permitted_at timestamptz,
  withdrawn_at timestamptz,
  -- The words they agreed to are the ones above, which cannot be edited later.
  CHECK (permitted_at IS NULL OR (words <> '' AND speaker IS NOT NULL AND places <> '{}'))
);
CREATE INDEX issuer_feedback_organization_idx ON public.issuer_feedback(organization_id, created_at DESC);
ALTER TABLE public.issuer_feedback ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.issuer_feedback FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.may_publish_feedback(_permitted_at timestamptz, _withdrawn_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT _permitted_at IS NOT NULL AND _withdrawn_at IS NULL AND now() < _permitted_at + interval '6 months';
$$;

CREATE FUNCTION public.save_feedback(_organization_id uuid, _score integer, _words text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE saved uuid;
BEGIN
  PERFORM public.require_feature('feedback');
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Organisation unavailable' USING ERRCODE = '42501'; END IF;
  IF (SELECT count(*) FROM public.issuer_feedback AS f WHERE f.organization_id = _organization_id AND f.created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'You have sent a lot of feedback today. Try again tomorrow' USING ERRCODE = 'PT429';
  END IF;
  INSERT INTO public.issuer_feedback (organization_id, user_id, score, words)
  VALUES (_organization_id, auth.uid(), _score, btrim(coalesce(_words, ''))) RETURNING id INTO saved;
  RETURN saved;
END;
$$;

-- Only the person who wrote the words can give permission. Any admin of the organisation can withdraw it,
-- and withdrawing works even when the feature is switched off.
CREATE FUNCTION public.set_testimonial_permission(_feedback_id uuid, _speaker text, _places text[], _logo boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE entry public.issuer_feedback;
BEGIN
  SELECT f.* INTO entry FROM public.issuer_feedback AS f WHERE f.id = _feedback_id AND public.is_org_admin(auth.uid(), f.organization_id) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Feedback unavailable' USING ERRCODE = '42501'; END IF;
  IF coalesce(cardinality(_places), 0) = 0 THEN
    UPDATE public.issuer_feedback SET withdrawn_at = now() WHERE id = entry.id AND permitted_at IS NOT NULL AND withdrawn_at IS NULL;
    RETURN;
  END IF;
  PERFORM public.require_feature('feedback');
  IF entry.user_id <> auth.uid() THEN RAISE EXCEPTION 'Only the person who wrote this can let us use it' USING ERRCODE = '42501'; END IF;
  IF entry.words = '' THEN RAISE EXCEPTION 'There are no words to publish' USING ERRCODE = 'PT400'; END IF;
  UPDATE public.issuer_feedback SET speaker = btrim(_speaker), places = _places, logo = coalesce(_logo, false), permitted_at = now(), withdrawn_at = NULL WHERE id = entry.id;
END;
$$;

CREATE FUNCTION public.get_feedback(_organization_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Organisation unavailable' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT jsonb_build_object('last_at', max(f.created_at), 'permitted', coalesce(jsonb_agg(jsonb_build_object(
      'id', f.id, 'words', f.words, 'speaker', f.speaker, 'until', f.permitted_at + interval '6 months') ORDER BY f.created_at DESC)
      FILTER (WHERE public.may_publish_feedback(f.permitted_at, f.withdrawn_at)), '[]'))
    FROM public.issuer_feedback AS f WHERE f.organization_id = _organization_id);
END;
$$;

CREATE FUNCTION public.support_feedback()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.require_support();
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC), '[]') FROM (
    SELECT f.id, f.organization_id, o.name AS org_name, f.score, f.words, f.created_at,
      f.permitted_at IS NOT NULL AND NOT public.may_publish_feedback(f.permitted_at, f.withdrawn_at) AS ended,
      public.may_publish_feedback(f.permitted_at, f.withdrawn_at) AS may_publish,
      -- What they agreed to is shown only while it holds, so nobody copies from an old permission.
      CASE WHEN public.may_publish_feedback(f.permitted_at, f.withdrawn_at) THEN jsonb_build_object(
        'speaker', f.speaker, 'places', f.places, 'logo', f.logo, 'permitted_at', f.permitted_at, 'until', f.permitted_at + interval '6 months') END AS permission
    FROM public.issuer_feedback AS f JOIN public.organizations AS o ON o.id = f.organization_id
    ORDER BY f.created_at DESC LIMIT 200) AS r);
END;
$$;

-- Closing an account empties it but keeps the rows other records point at, so feedback has to be deleted here.
CREATE FUNCTION public.delete_closed_feedback()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.issuer_feedback AS f USING public.organizations AS o, public.organizations AS closing
  WHERE closing.id = NEW.organization_id AND (f.user_id = closing.owner_id OR (o.id = f.organization_id AND o.owner_id = closing.owner_id));
  RETURN NEW;
END;
$$;
CREATE TRIGGER delete_closed_feedback AFTER INSERT ON public.support_actions
  FOR EACH ROW WHEN (NEW.action = 'close_account') EXECUTE FUNCTION public.delete_closed_feedback();

REVOKE ALL ON FUNCTION public.delete_closed_feedback(), public.may_publish_feedback(timestamptz, timestamptz), public.save_feedback(uuid, integer, text), public.get_feedback(uuid),
  public.set_testimonial_permission(uuid, text, text[], boolean), public.support_feedback() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_feedback(uuid, integer, text), public.get_feedback(uuid),
  public.set_testimonial_permission(uuid, text, text[], boolean), public.support_feedback() TO authenticated;
