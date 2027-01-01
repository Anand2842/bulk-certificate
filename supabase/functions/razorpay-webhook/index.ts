import { database, settlePayment, validSignature, type RazorpayPayment } from "../_shared/razorpay.ts";

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The other things sold: time for an offer on the verification page, and WhatsApp messages. */
async function settleOther(payment: RazorpayPayment) {
  if (payment.status !== "captured" || payment.currency !== "INR") return "not_captured";
  for (const settle of ["settle_scan_offer_order", "settle_whatsapp_order"]) {
    const { data, error } = await database.rpc(settle, { _provider_order_id: payment.order_id, _provider_payment_id: payment.id, _amount_paise: payment.amount });
    if (error?.code === "PT409") { // repeating the event cannot fix it
      console.error("Payment does not match its order", payment.id, payment.order_id);
      return "mismatch";
    }
    if (error) throw error;
    if (data) return "settled";
  }
  return "other_order";
}

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the event is unchecked JSON
async function handleEvent(event: any): Promise<string> {
  const payment = event.payload?.payment?.entity;
  const refund = event.payload?.refund?.entity;

  if (typeof event.event === "string" && event.event.startsWith("refund.") && refund) {
    const { data, error } = await database.rpc("record_credit_refund", {
      _payment_id: refund.payment_id, _provider_refund_id: refund.id, _amount_paise: refund.amount,
      _status: refund.status === "processed" || refund.status === "failed" ? refund.status : "pending",
      _refund_id: uuid.test(refund.notes?.refund_id ?? "") ? refund.notes.refund_id : null,
    });
    if (error) throw error;
    return data as string;
  }

  if (!["payment.captured", "order.paid", "payment.failed"].includes(event.event)) return "ignored";
  if (typeof payment?.order_id !== "string" || !payment.order_id) return "ignored";
  const { data: order, error } = await database.from("certificate_credit_orders")
    .select("provider_order_id")
    .eq("provider_order_id", payment.order_id)
    .maybeSingle();
  if (error) throw error;
  if (!order) return event.event === "payment.failed" ? "other_order" : await settleOther(payment);

  if (event.event === "payment.failed") {
    const { error: noteError } = await database.rpc("note_payment_problem", {
      _provider_order_id: payment.order_id, _problem: payment.error_description ?? "Payment failed",
    });
    if (noteError) throw noteError;
    return "failed";
  }
  try {
    return await settlePayment(payment) === null ? "not_captured" : "settled";
  } catch (settleError) {
    // The payment does not fit the order. Repeating the event cannot fix that, so support is told instead.
    if ((settleError as { code?: string }).code !== "PT422") throw settleError;
    console.error("Payment does not match its order", payment.id, payment.order_id);
    await database.rpc("note_payment_problem", {
      _provider_order_id: payment.order_id, _problem: `Payment ${payment.id} does not match this order`,
    });
    return "mismatch";
  }
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const secret = Deno.env.get("RAZORPAY_WEBHOOK_SECRET");
  if (!secret) return new Response(null, { status: 503 });
  const body = await request.text();
  if (!await validSignature(secret, body, request.headers.get("X-Razorpay-Signature"))) {
    return new Response(null, { status: 401 });
  }
  try {
    const eventId = request.headers.get("x-razorpay-event-id");
    if (eventId) {
      const { data: seen, error } = await database.from("payment_events").select("event_id").eq("event_id", eventId).maybeSingle();
      if (error) throw error;
      if (seen) return new Response(null, { status: 204 });
    }
    const event = JSON.parse(body);
    const outcome = await handleEvent(event);
    if (eventId) {
      // Saved only after the work is done. If two copies arrive together, both are safe to process.
      const { error } = await database.from("payment_events").insert({
        event_id: eventId, event: String(event.event), outcome,
        provider_payment_id: event.payload?.payment?.entity?.id ?? event.payload?.refund?.entity?.payment_id ?? null,
      });
      if (error && error.code !== "23505") throw error;
    }
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Payment webhook processing failed", error);
    return new Response(null, { status: 500 });
  }
});
