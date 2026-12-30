import { database } from "../_shared/razorpay.ts";
import { json, readableError, serveSignedIn } from "../_shared/http.ts";

serveSignedIn(async (input, caller) => {
  const keyId = Deno.env.get("RAZORPAY_KEY_ID");
  const keySecret = Deno.env.get("RAZORPAY_KEY_SECRET");
  if (!keyId || !keySecret) return json({ error: "Refunds are unavailable until Razorpay is set up." }, 503);

  // Checks that the caller is support staff and takes the unused credits out of the balance.
  const { data: refund, error } = await caller.rpc("begin_credit_refund", {
    _order_id: input.orderId, _quantity: input.quantity, _reason: input.reason,
  });
  if (error) {
    const message = readableError(error);
    if (!message) console.error("Could not start a refund", error);
    return json({ error: message ?? "Could not start the refund." }, message ? 409 : 502);
  }

  const record = async (status: string, providerRefundId: string | null) => {
    const { data, error: recordError } = await database.rpc("record_credit_refund", {
      _payment_id: refund.payment_id, _provider_refund_id: providerRefundId,
      _amount_paise: refund.amount_paise, _status: status, _refund_id: refund.id,
    });
    if (recordError) throw recordError;
    return data as string;
  };

  try {
    // The refund's own ID is the idempotency key, so pressing Refund again cannot pay twice.
    const response = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(refund.payment_id)}/refund`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${keyId}:${keySecret}`)}`,
        "Content-Type": "application/json",
        "X-Refund-Idempotency": refund.id,
      },
      body: JSON.stringify({ amount: refund.amount_paise, speed: "normal", receipt: refund.id, notes: { refund_id: refund.id } }),
      signal: AbortSignal.timeout(20_000),
    });
    if (response.ok) {
      const result = await response.json();
      if (typeof result.id !== "string" || result.amount !== refund.amount_paise) throw new Error("Refund mismatch");
      return json({ status: await record(result.status === "processed" ? "processed" : "pending", result.id), amount: refund.amount_paise });
    }
    // A clear refusal: nothing was paid, so the credits go back. Anything else may still go through.
    if (response.status >= 400 && response.status < 500 && ![408, 409, 429].includes(response.status)) {
      const detail = await response.json().catch(() => null);
      await record("failed", null);
      return json({ error: `Razorpay refused the refund${detail?.error?.description ? `: ${detail.error.description}` : "."} The credits were returned.` }, 409);
    }
    throw new Error(`Razorpay Refunds API returned ${response.status}`);
  } catch (error) {
    console.error("Refund not confirmed", error);
    return json({ error: "Razorpay has not confirmed this refund yet. Press Refund again to check. It cannot be paid twice." }, 502);
  }
});
