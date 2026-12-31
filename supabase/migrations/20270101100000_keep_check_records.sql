-- The checks and the history behind a certificate are kept as long as the certificate, whoever asks.
-- Emptying a whole table is refused too, because that skips the rule for single rows. Emptying the certificates would empty these two as well, so it is refused with them.
-- A wrong guess belongs to no certificate, so it can be cleared.
CREATE FUNCTION public.keep_certificate_records()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'Issued certificates, their checks and their history are never deleted.' USING ERRCODE = 'PT409';
END;
$$;
REVOKE ALL ON FUNCTION public.keep_certificate_records() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER keep_checks BEFORE DELETE ON public.certificate_verifications
FOR EACH ROW WHEN (OLD.certificate_id IS NOT NULL OR OLD.print_issuance_id IS NOT NULL) EXECUTE FUNCTION public.keep_certificate_records();
CREATE TRIGGER keep_history BEFORE DELETE ON public.certificate_lifecycle_events
FOR EACH ROW EXECUTE FUNCTION public.keep_certificate_records();

CREATE TRIGGER keep_all_checks BEFORE TRUNCATE ON public.certificate_verifications EXECUTE FUNCTION public.keep_certificate_records();
CREATE TRIGGER keep_all_history BEFORE TRUNCATE ON public.certificate_lifecycle_events EXECUTE FUNCTION public.keep_certificate_records();
