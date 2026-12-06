import { database, settlePayment, validSignature } from "../_shared/razorpay.ts";

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const secret = Deno.env.get("RAZORPAY_WEBHOOK_SECRET");
  if (!secret) return new Response(null, { status: 503 });
  const body = await request.text();
  if (!await validSignature(secret, body, request.headers.get("X-Razorpay-Signature"))) {
    return new Response(null, { status: 401 });
  }
  try {
    const event = JSON.parse(body);
    if (event.event === "payment.captured") {
      const payment = event.payload?.payment?.entity;
      if (typeof payment?.order_id !== "string" || !payment.order_id) return new Response(null, { status: 204 });
      const { data: order, error } = await database.from("certificate_credit_orders")
        .select("provider_order_id")
        .eq("provider_order_id", payment.order_id)
        .maybeSingle();
      if (error) throw error;
      if (order) await settlePayment(payment);
    }
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Payment webhook processing failed", error);
    return new Response(null, { status: 500 });
  }
});
