-- A certificate can be verified for as long as Qertiva operates, at no extra charge. An empty
-- valid_until means no end date. Publish the website that no longer shows the date first.
ALTER TABLE public.certificates ALTER COLUMN valid_until DROP NOT NULL, ALTER COLUMN valid_until DROP DEFAULT;
ALTER TABLE public.print_issuances ALTER COLUMN valid_until DROP NOT NULL, ALTER COLUMN valid_until DROP DEFAULT;
UPDATE public.certificates SET valid_until = NULL WHERE valid_until IS NOT NULL;
UPDATE public.print_issuances SET valid_until = NULL WHERE valid_until IS NOT NULL;

CREATE OR REPLACE FUNCTION public.guard_certificate_validity()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.valid_until := NULL;
    ELSIF NEW.valid_until IS DISTINCT FROM OLD.valid_until OR NEW.recipient_token IS DISTINCT FROM OLD.recipient_token THEN
      RAISE EXCEPTION 'The end date cannot be changed here' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Nothing is charged for keeping a certificate verifiable.
DROP FUNCTION public.extend_validity(text, uuid);
DROP FUNCTION public.list_ending_validity(uuid);
