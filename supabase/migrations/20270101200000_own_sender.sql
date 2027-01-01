-- Sending from an institute's own subdomain, from Growth upwards. An address that is not verified is never used: those emails go from Qertiva's.
ALTER TABLE public.email_senders ADD COLUMN stopped_at timestamptz;

-- When an address that worked stops working, the screen and one email to the owner say so.
CREATE FUNCTION public.note_sender_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.domain <> OLD.domain OR NEW.status = 'verified' THEN NEW.stopped_at := NULL;
  ELSIF OLD.status = 'verified' THEN
    NEW.stopped_at := now();
    PERFORM public.queue_issuer_email(NEW.organization_id, 'sender_stopped', 'sender_stopped:' || NEW.organization_id || ':' || (now() AT TIME ZONE 'Asia/Kolkata')::date,
      jsonb_build_object('address', NEW.local_part || '@' || NEW.domain));
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER note_sender_change BEFORE UPDATE ON public.email_senders FOR EACH ROW EXECUTE FUNCTION public.note_sender_change();
ALTER TABLE public.issuer_emails DROP CONSTRAINT issuer_emails_kind_check, ADD CONSTRAINT issuer_emails_kind_check CHECK (kind IN
  ('lead', 'ending', 'monthly_report', 'scan_spike', 'delivery_problem', 'correction_request', 'offer_removed', 'email_suspended', 'sender_stopped', 'batch_copy'));

-- As before. A subdomain now comes with Growth, because it is the only kind of address accepted.
DROP FUNCTION public.require_email_sender(uuid, boolean);
CREATE FUNCTION public.require_email_sender(_organization_id uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_org_admin(auth.uid(), _organization_id) THEN RAISE EXCEPTION 'Workspace unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.require_feature('email_senders');
  IF NOT public.has_growth_plan(_organization_id) THEN RAISE EXCEPTION 'Your own sending address comes with the Growth plan' USING ERRCODE = 'PT403'; END IF;
END;
$$;

-- Addresses whose DNS records are due for another look: waiting ones every half hour for 30 days, working ones once a day.
-- Marking them as checked first keeps two workers off the same one.
CREATE FUNCTION public.claim_email_senders()
RETURNS SETOF public.email_senders LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.email_senders AS s SET checked_at = now()
  WHERE public.feature_on('email_senders') AND s.organization_id IN (
    SELECT d.organization_id FROM public.email_senders AS d
    WHERE CASE WHEN d.status = 'verified' THEN d.checked_at < now() - interval '1 day'
      ELSE d.checked_at < now() - interval '30 minutes' AND coalesce(d.stopped_at, d.created_at) > now() - interval '30 days' END
    ORDER BY d.checked_at LIMIT 5 FOR UPDATE SKIP LOCKED)
  RETURNING s.*;
$$;
-- What the email service says about an address now, from a check or from a refused email.
CREATE FUNCTION public.update_email_sender(_domain text, _status text, _records jsonb DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.email_senders SET status = _status, records = coalesce(_records, records), checked_at = now() WHERE domain = lower(_domain);
$$;

REVOKE ALL ON FUNCTION public.note_sender_change(), public.require_email_sender(uuid), public.claim_email_senders(), public.update_email_sender(text, text, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.require_email_sender(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_email_senders(), public.update_email_sender(text, text, jsonb) TO service_role;
