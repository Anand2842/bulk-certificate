-- An issued certificate is never deleted, by anyone, on any route. That includes deleting a
-- batch, an organisation or an account, because each of those reaches the certificates.
-- A certificate can only be revoked, expire or be replaced, and it keeps answering its QR code.
CREATE FUNCTION public.keep_issued_certificates()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'Issued certificates are kept so their QR codes always work. Revoke the certificate instead.' USING ERRCODE = 'PT409';
END;
$$;
CREATE TRIGGER keep_issued_certificates BEFORE DELETE ON public.certificates
FOR EACH ROW WHEN (OLD.status <> 'draft') EXECUTE FUNCTION public.keep_issued_certificates();
CREATE TRIGGER keep_print_certificates BEFORE DELETE ON public.print_issuances
FOR EACH ROW EXECUTE FUNCTION public.keep_issued_certificates();

-- The batch holds the design its certificates are drawn from, so it stays with them.
CREATE FUNCTION public.keep_issued_batches()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.certificates AS c WHERE c.batch_id = OLD.id AND c.status <> 'draft') THEN
    RAISE EXCEPTION 'This batch has issued certificates, so it must be kept. Revoke a certificate instead.' USING ERRCODE = 'PT409';
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER keep_issued_batches BEFORE DELETE ON public.certificate_batches
FOR EACH ROW EXECUTE FUNCTION public.keep_issued_batches();

-- Closes the account that owns this organisation. Personal details go. What a verification
-- page shows stays: the recipient's name, the published fields and who issued it. Payment
-- records stay too. The account row is emptied, not deleted, because those records point at it.
CREATE FUNCTION public.support_close_account(_organization_id uuid, _reason text, _request_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := public.require_support();
  account uuid;
  owned uuid[];
BEGIN
  SELECT owner_id INTO STRICT account FROM public.organizations WHERE id = _organization_id;
  IF public.is_support(account) THEN
    RAISE EXCEPTION 'Remove this person from support first' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public.support_actions (id, actor_id, organization_id, action, reason)
  VALUES (_request_id, actor, _organization_id, 'close_account', _reason) ON CONFLICT (id) DO NOTHING;
  IF NOT FOUND THEN RETURN; END IF; -- the same press, sent twice

  SELECT array_agg(id) INTO owned FROM public.organizations WHERE owner_id = account;
  DELETE FROM public.certificate_emails WHERE organization_id = ANY (owned);
  DELETE FROM public.certificate_whatsapp WHERE organization_id = ANY (owned);
  DELETE FROM public.certificate_reports WHERE organization_id = ANY (owned);
  DELETE FROM public.certificates WHERE organization_id = ANY (owned) AND status = 'draft';
  UPDATE public.certificates SET recipient_email = NULL, recipient_phone = NULL
  WHERE organization_id = ANY (owned) AND (recipient_email IS NOT NULL OR recipient_phone IS NOT NULL);
  UPDATE public.certificate_batches SET recipient_rows = '[]', csv_file_url = NULL WHERE organization_id = ANY (owned);
  UPDATE public.print_proofs SET snapshot = '[]', print_rows = '[]', expires_at = least(expires_at, now())
  WHERE order_id IN (SELECT id FROM public.print_orders WHERE organization_id = ANY (owned));
  UPDATE public.print_orders SET roster = '[]', upload_token = gen_random_uuid() WHERE organization_id = ANY (owned);
  UPDATE public.organizations SET verification_description = NULL, verification_cta_label = NULL, verification_cta_url = NULL
  WHERE id = ANY (owned);

  DELETE FROM public.organization_members WHERE user_id = account OR organization_id = ANY (owned);
  DELETE FROM public.signup_attempts WHERE user_id = account;
  DELETE FROM auth.sessions WHERE user_id = account;
  DELETE FROM auth.identities WHERE user_id = account;
  UPDATE auth.users SET email = 'closed-' || id || '@account.invalid', phone = NULL, encrypted_password = '',
    raw_user_meta_data = '{}', banned_until = '2999-12-31'
  WHERE id = account;
END;
$$;
REVOKE ALL ON FUNCTION public.keep_issued_certificates(), public.keep_issued_batches(),
  public.support_close_account(uuid, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.support_close_account(uuid, text, uuid) TO authenticated;
