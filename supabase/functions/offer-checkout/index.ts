import { json, readableError, serveSignedIn } from "../_shared/http.ts";
import { database, payMockOrder, razorpaySetup, validSignature } from "../_shared/razorpay.ts";

/** What is sold here. The database functions are named after it: create_, link_ and settle_. `settled` names what the answer tells the page. */
const products = {
  offers: { order: "scan_offer_order", settled: "endsAt", details: (input: Record<string, unknown>) => ({ _level: input.level, _days: input.days }) },
  whatsapp: { order: "whatsapp_order", settled: "messages", details: (input: Record<string, unknown>) => ({ _messages: input.messages }) },
};

/** Sells time for offers on the verification page, and WhatsApp messages. The price comes from the database, never from the browser. */
serveSignedIn(async (input, caller) => {
  const setup = razorpaySetup();
  if (!setup) return json({ error: "Online payment is not available yet. Contact support." }, 503);
  const product = input.product === "whatsapp" ? products.whatsapp : products.offers;
  try {
    if (input.action === "start") {
      const { data: made, error } = await caller.rpc(`create_${product.order}`, { _organization_id: input.organizationId, ...product.details(input) });
      if (error) {
        const message = readableError(error);
        if (message) return json({ error: message }, 409);
        throw error;
      }
      const response = await setup.request("orders", { method: "POST", body: JSON.stringify({ amount: made.amount_paise, currency: "INR", receipt: made.id, partial_payment: false }) });
      if (!response.ok) throw new Error(`Razorpay Orders API returned ${response.status}`);
      const order = await response.json();
      if (typeof order.id !== "string" || !/^order_[a-z\d]+$/i.test(order.id) || order.amount !== made.amount_paise || order.currency !== "INR") throw new Error("Order mismatch");
      const { data: linked, error: linkError } = await database.rpc(`link_${product.order}`, { _id: made.id, _provider_order_id: order.id });
      if (linkError || !linked) throw linkError ?? new Error("Could not link the order");
      return json({ orderId: order.id, amount: order.amount, keyId: setup.keyId, ...(setup.mock && { mock: true }) });
    }

    if (typeof input.orderId !== "string" || !/^order_[a-z\d]+$/i.test(input.orderId)) return json({ error: "Invalid payment." }, 400);

    if (input.action === "confirm") {
      if (typeof input.paymentId !== "string" || !/^pay_[a-z\d]+$/i.test(input.paymentId) || !await validSignature(setup.keySecret, `${input.orderId}|${input.paymentId}`, input.signature)) {
        return json({ error: "Could not verify this payment." }, 400);
      }
      const response = await setup.request(`payments/${input.paymentId}`);
      if (!response.ok) throw new Error(`Razorpay Payments API returned ${response.status}`);
      const payment = await response.json();
      if (payment.order_id !== input.orderId || payment.id !== input.paymentId || payment.currency !== "INR") return json({ error: "Payment does not match this order." }, 400);
      if (payment.status !== "captured") return json({ [product.settled]: null }); // the webhook finishes it
      // What was bought goes to the workspace on the order, whoever confirms it.
      const { data, error } = await database.rpc(`settle_${product.order}`, { _provider_order_id: input.orderId, _provider_payment_id: payment.id, _amount_paise: payment.amount });
      if (error) throw error;
      return json({ [product.settled]: data });
    }

    if (input.action === "mock-pay" && setup.mock) {
      const { data: order, error } = await database.from("test_payments").select("entity").eq("id", input.orderId).eq("kind", "order").maybeSingle();
      if (error) throw error;
      return order ? json(await payMockOrder(input.orderId, order.entity.amount)) : json({ error: "Order unavailable." }, 404);
    }
    return json({ error: "Invalid request." }, 400);
  } catch (error) {
    console.error("Offer checkout failed", error);
    return json({ error: "The payment could not be updated. Try again or contact support." }, 502);
  }
});
