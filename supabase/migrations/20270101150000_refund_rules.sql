-- The Refund Policy, kept by the server: ask within 7 days, and only for credits from that payment that are still unused.
-- Support can go past the 7 days when the customer asked in time, or when the fault was ours (policy sections 3 and 4). That is recorded.
DROP FUNCTION public.begin_credit_refund(uuid, integer, text);
CREATE FUNCTION public.begin_credit_refund(_order_id uuid, _quantity integer, _reason text, _after_7_days boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := public.require_support();
  purchase public.certificate_credit_orders;
  refund public.certificate_credit_refunds;
  done_quantity integer;
  done_amount integer;
  bought bigint;
  held integer;
  unused integer;
BEGIN
  SELECT * INTO purchase FROM public.certificate_credit_orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR purchase.paid_at IS NULL THEN RAISE EXCEPTION 'This order has no payment to refund' USING ERRCODE = 'PT409'; END IF;
  -- Pressing Refund again after a lost response continues the same refund.
  SELECT * INTO refund FROM public.certificate_credit_refunds WHERE order_id = _order_id AND status = 'pending';
  IF NOT FOUND THEN
    IF purchase.paid_at + interval '7 days' < now() AND _after_7_days IS NOT TRUE THEN
      RAISE EXCEPTION 'The 7 days to ask for a refund have ended. Confirm that the customer asked in time, or that the fault was ours' USING ERRCODE = 'PT409';
    END IF;
    SELECT coalesce(sum(r.quantity), 0), coalesce(sum(r.amount_paise), 0) INTO done_quantity, done_amount
    FROM public.certificate_credit_refunds AS r WHERE r.order_id = _order_id AND r.status = 'processed';

    -- The oldest credits are used first. So whatever came after this payment is still in the balance, and only the rest can be from it.
    SELECT a.balance INTO held FROM public.certificate_credit_accounts AS a WHERE a.account_id = purchase.account_id FOR UPDATE;
    SELECT coalesce(max(e.id), 0) INTO bought FROM public.certificate_credit_entries AS e WHERE e.reason = 'purchase' AND e.reference_id = _order_id;
    SELECT least(purchase.quantity - done_quantity, held - coalesce(sum(e.paid_change), 0)) INTO unused
    FROM public.certificate_credit_entries AS e
    WHERE e.account_id = purchase.account_id AND (
      (e.id > bought AND e.paid_change > 0 AND e.reason IN ('purchase', 'free_code', 'support'))
      OR (e.reason IN ('refund', 'refund_failed') AND EXISTS (
        SELECT 1 FROM public.certificate_credit_refunds AS r JOIN public.certificate_credit_entries AS p ON p.reason = 'purchase' AND p.reference_id = r.order_id
        WHERE r.id = e.reference_id AND p.id > bought)));
    IF coalesce(unused, 0) < 1 OR done_amount >= purchase.amount_paise THEN
      RAISE EXCEPTION 'No unused credits are left from this payment. Used credits cannot be refunded' USING ERRCODE = 'PT409';
    END IF;
    IF _quantity IS NULL OR _quantity NOT BETWEEN 1 AND unused THEN
      RAISE EXCEPTION 'Choose 1 to %. Only unused credits from this payment can be refunded', unused USING ERRCODE = 'PT409';
    END IF;

    UPDATE public.certificate_credit_accounts SET balance = balance - _quantity WHERE account_id = purchase.account_id;
    INSERT INTO public.certificate_credit_refunds (order_id, quantity, amount_paise, reason, requested_by)
    VALUES (_order_id, _quantity, CASE WHEN _quantity = purchase.quantity - done_quantity THEN purchase.amount_paise - done_amount
      ELSE least(purchase.amount_paise - done_amount, round(purchase.amount_paise::numeric * _quantity / purchase.quantity)::integer) END, _reason, actor)
    RETURNING * INTO refund;
    INSERT INTO public.certificate_credit_entries (account_id, reason, paid_change, reference_id)
    VALUES (purchase.account_id, 'refund', -_quantity, refund.id);
    INSERT INTO public.support_actions (actor_id, organization_id, action, detail, reason)
    VALUES (actor, (SELECT o.id FROM public.organizations AS o WHERE o.owner_id = purchase.account_id ORDER BY o.created_at LIMIT 1),
      'refund', jsonb_build_object('order_id', _order_id, 'refund_id', refund.id, 'quantity', _quantity, 'amount_paise', refund.amount_paise)
        || CASE WHEN purchase.paid_at + interval '7 days' < now() THEN '{"after_7_days": true}'::jsonb ELSE '{}'::jsonb END, _reason);
  END IF;
  RETURN jsonb_build_object('id', refund.id, 'payment_id', purchase.provider_payment_id, 'amount_paise', refund.amount_paise, 'quantity', refund.quantity);
END;
$$;
REVOKE ALL ON FUNCTION public.begin_credit_refund(uuid, integer, text, boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.begin_credit_refund(uuid, integer, text, boolean) TO authenticated;
