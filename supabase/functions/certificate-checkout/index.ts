import { database, payMockOrder, razorpaySetup, settlePayment, validSignature, type RazorpayPayment } from "../_shared/razorpay.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: corsHeaders });

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method unavailable." }, 405);
  const token = request.headers.get("Authorization")?.match(/^Bearer ([^ ]+)$/i)?.[1];
  if (!token) return json({ error: "Sign in to purchase credits." }, 401);
  const { data: { user }, error: authError } = await database.auth.getUser(token);
  if (authError || !user) return json({ error: "Sign in to purchase credits." }, 401);

  const setup = razorpaySetup();
  if (!setup) return json({ error: "Online checkout is unavailable. Contact support for credits." }, 503);
  const { keyId, keySecret, request: providerRequest } = setup;

  const input = await request.json().catch(() => null);
  if (!input || typeof input !== "object") return json({ error: "Invalid checkout request." }, 400);

  try {
    if (input.action === "start") {
      if (!Number.isInteger(input.quantity) || !Number.isInteger(input.amount)
        || (input.coupon != null && (typeof input.coupon !== "string" || input.coupon.length > 32))) {
        return json({ error: "Choose a valid pack and coupon." }, 400);
      }
      const { data: localId, error } = await database.rpc("create_certificate_credit_order", {
        _account_id: user.id, _quantity: input.quantity, _coupon: input.coupon ?? null, _expected_amount: input.amount,
      });
      if (error?.code === "PT400" || error?.code === "PT409") return json({ error: error.message }, 409);
      if (error) throw error;

      const response = await providerRequest("orders", {
        method: "POST",
        body: JSON.stringify({ amount: input.amount, currency: "INR", receipt: localId, partial_payment: false }),
      });
      if (!response.ok) throw new Error(`Razorpay Orders API returned ${response.status}`);
      const order = await response.json();
      if (typeof order.id !== "string" || !/^order_[a-z\d]+$/i.test(order.id)
        || order.amount !== input.amount || order.currency !== "INR") throw new Error("Order mismatch");
      const { data: storedOrder, error: saveError } = await database.from("certificate_credit_orders")
        .update({ provider_order_id: order.id }).eq("id", localId).select("provider_order_id").single();
      if (saveError) throw saveError;
      if (storedOrder.provider_order_id !== order.id) throw new Error("Could not link the checkout order");

      return json({ orderId: order.id, amount: order.amount, keyId });
    }

    if (input.action === "confirm") {
      if (typeof input.orderId !== "string" || !/^order_[a-z\d]+$/i.test(input.orderId)
        || typeof input.paymentId !== "string" || !/^pay_[a-z\d]+$/i.test(input.paymentId)) {
        return json({ error: "Invalid payment confirmation." }, 400);
      }
      const { data: order, error } = await database.from("certificate_credit_orders")
        .select("provider_order_id")
        .eq("provider_order_id", input.orderId).eq("account_id", user.id).maybeSingle();
      if (error) throw error;
      if (!order || !await validSignature(keySecret, `${order.provider_order_id}|${input.paymentId}`, input.signature)) {
        return json({ error: "Could not verify this payment." }, 400);
      }
      const response = await providerRequest(`payments/${input.paymentId}`);
      if (!response.ok) throw new Error(`Razorpay Payments API returned ${response.status}`);
      const payment = await response.json();
      if (payment.order_id !== order.provider_order_id || payment.id !== input.paymentId) {
        return json({ error: "Payment does not match this order." }, 400);
      }
      return json({ balance: await settlePayment(payment) });
    }

    if (input.action === "mock-pay" && setup.mock) {
      const { data: order, error } = await database.from("certificate_credit_orders")
        .select("provider_order_id, amount_paise").eq("provider_order_id", String(input.orderId)).eq("account_id", user.id).maybeSingle();
      if (error) throw error;
      if (!order) return json({ error: "Order unavailable." }, 404);
      return json(await payMockOrder(order.provider_order_id, order.amount_paise));
    }

    if (input.action === "recover") {
      const { data: orders, error } = await database.from("certificate_credit_orders")
        .select("provider_order_id, amount_paise")
        .eq("account_id", user.id)
        .not("provider_order_id", "is", null)
        .is("paid_at", null)
        .order("created_at", { ascending: false })
        .limit(5);
      if (error) throw error;

      const results = await Promise.allSettled(orders.map(async (order) => {
        const response = await providerRequest(`orders/${encodeURIComponent(order.provider_order_id)}/payments`);
        if (!response.ok) throw new Error(`Razorpay order payments returned ${response.status}`);
        const { items } = await response.json() as { items?: RazorpayPayment[] };
        if (!Array.isArray(items)) throw new Error("Invalid Razorpay order payments");

        const captured = items.find((payment) => payment.status === "captured");
        if (!captured) return false;
        if (captured.order_id !== order.provider_order_id || captured.amount !== order.amount_paise
          || captured.currency !== "INR" || !/^pay_[a-z\d]+$/i.test(captured.id)) {
          throw new Error("Captured payment does not match its credit order");
        }
        return await settlePayment(captured) !== null;
      }));

      let recovered = 0;
      let checkIncomplete = false;
      for (const result of results) {
        if (result.status === "rejected") {
          console.error("Could not reconcile a credit order", result.reason);
          checkIncomplete = true;
        } else if (result.value) {
          recovered++;
        }
      }
      return json({ recovered, checkIncomplete });
    }

    return json({ error: "Invalid checkout request." }, 400);
  } catch (error) {
    console.error("Checkout failed", error);
    return json({ error: "Checkout could not be updated. Try again or contact support." }, 502);
  }
});
