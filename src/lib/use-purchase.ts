import { useState } from "react";
import { callFunction } from "@/lib/edge-function";
import { openRazorpayCheckout, type CheckoutResult } from "@/lib/razorpay-checkout";
import { errorMessage } from "@/lib/utils";

/** Pays for something other than certificate credits. The function works out the price and what was bought. */
export function usePurchase(product: "offers" | "whatsapp", onPaid: () => void) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  const call = <T,>(body: Record<string, unknown>) => callFunction<T>("offer-checkout", { product, ...body }, "Payment is not available. Contact support.");
  const failed = (failure: unknown) => { setBusy(false); setMessage({ text: errorMessage(failure, "The payment could not be completed."), error: true }); };

  /** `thanks` turns the answer into words, or returns nothing while the bank has not confirmed. */
  async function buy<Settled>(details: Record<string, unknown>, description: string, thanks: (settled: Settled) => string | null) {
    const confirm = async (payment: CheckoutResult) => {
      const settled = await call<Settled>({ action: "confirm", orderId: payment.razorpay_order_id, paymentId: payment.razorpay_payment_id, signature: payment.razorpay_signature });
      setMessage({ text: thanks(settled) ?? "We are waiting for the bank to confirm. This page will update by itself." });
      onPaid();
    };
    setBusy(true);
    setMessage(undefined);
    try {
      const order = await call<{ orderId: string; amount: number; keyId: string; mock?: boolean }>({ action: "start", ...details });
      // The stand-in for Razorpay on test systems has no payment window.
      if (order.mock) { await confirm(await call<CheckoutResult>({ action: "mock-pay", orderId: order.orderId })); return setBusy(false); }
      await openRazorpayCheckout({
        key: order.keyId, order_id: order.orderId, amount: order.amount, currency: "INR", name: "Qertiva", description,
        modal: { ondismiss: () => setBusy(false) },
        handler: (payment) => { void confirm(payment).then(() => setBusy(false)).catch(failed); },
      });
    } catch (failure) { failed(failure); }
  }
  return { busy, message, buy };
}
