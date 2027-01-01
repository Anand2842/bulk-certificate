import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Coins, Loader2, RefreshCw } from "lucide-react";
import { BrandingByPlan } from "@/components/BrandingByPlan";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PermittedQuotes } from "@/components/Feedback";
import { UsageMeter, useCertificateUsage } from "@/components/UsageMeter";
import { supabase } from "@/integrations/supabase/client";
import { usePublicCoupons } from "@/hooks/use-public-coupons";
import { loadCreditOrders, receiptNumber } from "@/lib/credit-orders";
import { POLICIES_APPROVED } from "@/lib/business";
import { COUPON_NOTE, creditPacks, ENTERPRISE_EMAIL, ENTERPRISE_NOTE, formatRupees, GST_NOTE, launchOfferActive, quoteCreditPack } from "@/lib/pricing";
import { openRazorpayCheckout } from "@/lib/razorpay-checkout";
import { count, longDate } from "@/lib/usage";
import { useAuth } from "@/contexts/AuthContext";

const Billing = () => {
  const { user } = useAuth();
  const [quantity, setQuantity] = useState<number>(creditPacks[0].quantity);
  const [coupon, setCoupon] = useState("");
  const [discount, setDiscount] = useState<{ code: string; percent: number; amount: number; quantity: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [applying, setApplying] = useState(false);
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [paymentCheck, setPaymentCheck] = useState<{ message: string; error?: boolean } | null>(null);
  const { data: coupons } = usePublicCoupons();
  const wallet = useCertificateUsage();
  const orders = useQuery({ queryKey: ["credit-orders", user?.id], enabled: Boolean(user), queryFn: loadCreditOrders });

  const offer = launchOfferActive();
  const subtotal = quoteCreditPack(quantity);
  const normalizedCoupon = coupon.trim().toUpperCase();
  const applied = discount?.quantity === quantity && discount.code === normalizedCoupon ? discount : null;
  const total = applied?.amount ?? subtotal;
  const needsCoupon = normalizedCoupon.length > 0 && !applied;

  const applyCoupon = async (code = normalizedCoupon) => {
    if (subtotal === null || !code) return;
    setCoupon(code);
    setApplying(true);
    setErrorMessage("");
    setMessage("");
    // A free credit code works at once and needs no payment. Anything else is tried as a discount.
    const free = await supabase.rpc("redeem_free_credit_code", { _code: code });
    if (free.error || free.data) {
      setDiscount(null);
      if (free.data) {
        setCoupon("");
        await wallet.refetch();
        setMessage(`${free.data.toLocaleString("en-IN")} free credits added, with everything in the ${creditPacks.find((pack) => pack.quantity === free.data)?.name} plan. Nothing to pay.`);
      } else setErrorMessage(free.error?.code === "PT409" ? free.error.message : "Could not check this code. Try again.");
      setApplying(false);
      return;
    }
    const { data, error } = await supabase.rpc("quote_certificate_credits", { _quantity: quantity, _coupon: code }).single();
    if (error || !data?.coupon_code) {
      setDiscount(null);
      setErrorMessage(error?.code === "PT400" ? error.message : "Could not apply this coupon. Try again.");
    } else {
      setDiscount({ code: data.coupon_code, percent: data.discount_percent, amount: data.total_paise, quantity });
    }
    setApplying(false);
  };

  const startCheckout = async () => {
    if (total === null || needsCoupon || busy || checkingPayment) return;
    setBusy(true);
    setMessage("");
    setErrorMessage("");
    try {
      const { data: order, error } = await supabase.functions.invoke("certificate-checkout", {
        body: { action: "start", quantity, amount: total, coupon: applied?.code },
      });
      if (error || !order?.orderId) {
        const response = error && "context" in error && error.context instanceof Response ? error.context : null;
        const detail = await response?.json().catch(() => null);
        throw new Error(detail?.error ?? "Checkout is unavailable. Contact support for credits.");
      }
      let confirming = false;
      await openRazorpayCheckout({
        key: order.keyId,
        order_id: order.orderId,
        amount: order.amount,
        currency: "INR",
        name: "Qertiva",
        description: `${quantity.toLocaleString("en-IN")} certificate credits`,
        modal: { ondismiss: () => {
          if (confirming) return;
          setBusy(false);
          setMessage("If you paid, select Check payment to update your credits.");
        } },
        handler: async (payment) => {
          confirming = true;
          setMessage("Confirming payment…");
          try {
            const { data, error: confirmationError } = await supabase.functions.invoke("certificate-checkout", {
              body: {
                action: "confirm",
                orderId: payment.razorpay_order_id,
                paymentId: payment.razorpay_payment_id,
                signature: payment.razorpay_signature,
              },
            });
            if (confirmationError || data?.balance == null) throw new Error("Payment confirmation pending");
            await Promise.all([wallet.refetch(), orders.refetch()]);
            setMessage(`${quantity.toLocaleString("en-IN")} credits added.`);
          } catch {
            setMessage("Payment confirmation pending. Select Check payment before buying again.");
          } finally {
            setBusy(false);
          }
        },
      });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not start checkout.");
      setBusy(false);
    }
  };

  const checkPayment = async () => {
    if (busy || checkingPayment) return;
    setCheckingPayment(true);
    setErrorMessage("");
    setMessage("");
    setPaymentCheck(null);
    try {
      const { data, error } = await supabase.functions.invoke<{ recovered: number; checkIncomplete: boolean }>(
        "certificate-checkout",
        { body: { action: "recover" } },
      );
      await Promise.all([wallet.refetch(), orders.refetch()]);
      if (error || !data) throw new Error("Payment check unavailable");
      const messages = [];
      if (data.recovered) messages.push("Captured payments were added to your balance.");
      if (data.checkIncomplete) messages.push("Some payments couldn’t be checked. Try again shortly.");
      setPaymentCheck({ message: messages.join(" ") || "No new credits confirmed. Check again if you just paid." });
    } catch {
      setPaymentCheck({ message: "Could not check payment status. Try again shortly or contact support.", error: true });
    } finally {
      setCheckingPayment(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-7 sm:px-7 sm:py-9 lg:px-9">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Certificate credits</h1>
          <p className="mt-2 text-sm text-muted-foreground">One credit issues one certificate, with lifetime QR verification.</p>
        </div>
        <Button variant="outline" disabled={busy || checkingPayment} onClick={() => { void checkPayment(); }}>
          {checkingPayment ? <Loader2 className="animate-spin" /> : <RefreshCw />} {checkingPayment ? "Checking payment…" : "Check payment"}
        </Button>
      </header>
      {paymentCheck && (
        <p role={paymentCheck.error ? "alert" : "status"} className={`workspace-panel p-4 text-sm ${paymentCheck.error ? "text-destructive" : "text-muted-foreground"}`}>
          {paymentCheck.message}
        </p>
      )}
      <div className="space-y-5 rounded-[20px] bg-secondary p-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-xl bg-card text-primary"><Coins className="size-5" /></span>
            <div>
              <p className="text-sm text-muted-foreground">You can issue</p>
              <p className="text-xl font-extrabold" aria-live="polite">{wallet.isPending ? "Checking…" : !wallet.data ? "Balance unavailable" : `${wallet.data.available.toLocaleString("en-IN")} certificates`}</p>
            </div>
          </div>
          <Button variant="ghost" size="sm" disabled={wallet.isFetching} onClick={() => { void wallet.refetch(); }}>Refresh balance</Button>
        </div>
        {wallet.data && <>
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Free balance</dt>
              <dd className="text-lg font-bold">{count(wallet.data.free_left)}</dd>
              <dd className="text-muted-foreground">{wallet.data.resets_at ? "Resets every year." : "The year starts with your first certificate."} Unused ones do not carry over.</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Paid balance</dt>
              <dd className="text-lg font-bold">{count(wallet.data.paid_left, "credit")}</dd>
              <dd className="text-muted-foreground">Stays in your balance while your account is active.</dd>
            </div>
          </dl>
          <div className="[&_[role=progressbar]]:bg-card"><UsageMeter usage={wallet.data} buyLink={false} /></div>
          <p className="text-sm text-muted-foreground">Free certificates are used first, then paid credits. They are used only when certificates are issued. If a batch cannot be issued, none are used.</p>
        </>}
      </div>
      <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,0.86fr)]">
        <fieldset disabled={busy || applying} className="workspace-panel space-y-3 p-4 sm:p-5">
          <legend className="rounded-lg border bg-card px-3 py-1 text-sm font-bold">Choose a pack</legend>
          {creditPacks.map((pack) => (
            <label key={pack.quantity} className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-secondary/60">
              <input type="radio" name="pack" checked={quantity === pack.quantity} onChange={() => setQuantity(pack.quantity)} />
              <span className="flex-1"><span className="font-semibold">{pack.name}</span> <span className="block text-muted-foreground">{pack.quantity.toLocaleString("en-IN")} credits{pack.quantity >= 500 && ". Qertiva’s name comes off, full analytics"}</span></span>
              <span className="text-right">
                {offer && <><span className="sr-only">Full price </span><s className="mr-2 text-muted-foreground">{formatRupees(pack.pricePaise)}</s><span className="sr-only">Launch price </span></>}
                <strong>{formatRupees(offer ? pack.launchPaise : pack.pricePaise)}</strong>
                {offer && <span className="block text-muted-foreground">Launch offer until 18 Feb</span>}
              </span>
            </label>
          ))}
        </fieldset>
        <section className="workspace-panel space-y-4 p-4 sm:p-5">
          <h2 className="text-xl font-extrabold">Order summary</h2>
          <div className="space-y-2">
            <Label htmlFor="coupon">Coupon code</Label>
            <div className="flex gap-2">
              <Input id="coupon" value={coupon} maxLength={32} disabled={busy || applying} className="min-w-0"
                onChange={(event) => { setCoupon(event.target.value); setErrorMessage(""); }} />
              <Button variant="outline" disabled={!needsCoupon || subtotal === null || busy || applying}
                onClick={() => { void applyCoupon(); }}>{applying ? "Applying…" : "Apply"}</Button>
            </div>
            {!!coupons?.length && (
              <p className="flex flex-wrap gap-2 text-xs">
                {coupons.map((offer) => (
                  <button key={offer.code} type="button" disabled={busy || applying || subtotal === null} className="rounded border px-2 py-1"
                    onClick={() => { void applyCoupon(offer.code); }}>
                    {offer.code} · {offer.discount_percent}% off
                  </button>
                ))}
              </p>
            )}
            {applied && <p className="text-sm text-muted-foreground">{applied.percent}% discount applied</p>}
            {offer && <p className="text-sm text-muted-foreground">Launch offer applied: 50% off, rounded down to the rupee. {COUPON_NOTE}</p>}
          </div>
          <div className="flex justify-between border-t pt-4 font-semibold"><span>Total payable</span><span>{total === null ? "—" : formatRupees(total)}</span></div>
          <p className="text-sm text-muted-foreground">{GST_NOTE}{POLICIES_APPROVED && <> <a href="/refunds" target="_blank" rel="noreferrer" className="font-medium text-foreground underline">Refund policy</a></>}</p>
          <Button variant="hero" className="w-full" disabled={total === null || needsCoupon || busy || applying || checkingPayment} onClick={startCheckout}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Pay securely
          </Button>
          {errorMessage && <p role="alert" className="text-sm text-destructive">{errorMessage}</p>}
          {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
        </section>
      </div>
      {!!orders.data?.length && (
        <section aria-labelledby="payments-heading" className="workspace-panel">
          <h2 id="payments-heading" className="border-b px-4 py-3 text-xl font-extrabold sm:px-5">Payments</h2>
          <ul className="divide-y text-sm">
            {orders.data.map((order) => (
              <li key={order.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
                <div>
                  <p className="font-semibold">{order.quantity.toLocaleString("en-IN")} credits · {formatRupees(order.amount_paise)}</p>
                  <p className="text-muted-foreground">{longDate(order.paid_at!)} · {receiptNumber(order)}</p>
                  {order.refunds.filter(({ status }) => status !== "failed").map((refund) => (
                    <p key={refund.id} className="text-muted-foreground">{formatRupees(refund.amount_paise)} {refund.status === "processed" ? "refunded" : "refund on its way"}</p>
                  ))}
                </div>
                <Button variant="outline" size="sm" asChild><Link to={`/receipt/${order.id}`} aria-label={`Receipt ${receiptNumber(order)}`}>Receipt</Link></Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <PermittedQuotes />
      <BrandingByPlan />
      <p className="mt-6 text-sm text-muted-foreground"><strong className="text-foreground">Enterprise.</strong> {ENTERPRISE_NOTE}{" "}
        <a href={`mailto:${ENTERPRISE_EMAIL}?subject=Enterprise%20pricing`} className="font-medium text-foreground underline">Contact sales</a>
      </p>
    </div>
  );
};

export default Billing;
