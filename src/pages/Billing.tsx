import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Coins, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { usePublicCoupons } from "@/hooks/use-public-coupons";
import { creditPacks, ENTERPRISE_EMAIL, formatRupees, MAX_SELF_SERVE_CERTIFICATES, quoteCreditPack } from "@/lib/pricing";
import { openRazorpayCheckout } from "@/lib/razorpay-checkout";
import { useAuth } from "@/contexts/AuthContext";

const Billing = () => {
  const { user } = useAuth();
  const [selected, setSelected] = useState<number | "custom">(100);
  const [custom, setCustom] = useState("1500");
  const [coupon, setCoupon] = useState("");
  const [discount, setDiscount] = useState<{ code: string; percent: number; amount: number; quantity: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [applying, setApplying] = useState(false);
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [paymentCheck, setPaymentCheck] = useState<{ message: string; error?: boolean } | null>(null);
  const { data: coupons } = usePublicCoupons();
  const wallet = useQuery({
    queryKey: ["certificate-wallet", user?.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_certificate_credit_balance");
      if (error) throw error;
      return data;
    },
  });

  const quantity = selected === "custom" ? Number(custom) : selected;
  const subtotal = selected === "custom" && quantity <= 1000 ? null : quoteCreditPack(quantity);
  const normalizedCoupon = coupon.trim().toUpperCase();
  const applied = discount?.quantity === quantity && discount.code === normalizedCoupon ? discount : null;
  const total = applied?.amount ?? subtotal;
  const needsCoupon = normalizedCoupon.length > 0 && !applied;

  const applyCoupon = async (code = normalizedCoupon) => {
    if (subtotal === null || !code) return;
    setCoupon(code);
    setApplying(true);
    setErrorMessage("");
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
        name: "CertifyPro",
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
            await wallet.refetch();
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
      await wallet.refetch();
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
          <p className="mt-2 text-sm text-muted-foreground">One credit issues one certificate.</p>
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
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#e6dafe] p-4 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-xl bg-card text-primary"><Coins className="size-5" /></span>
          <div>
            <p className="text-sm text-muted-foreground">Available balance</p>
            <p className="text-xl font-extrabold" aria-live="polite">{wallet.isPending ? "Checking…" : wallet.data == null ? "Balance unavailable" : `${wallet.data.toLocaleString("en-IN")} credits`}</p>
          </div>
        </div>
        <Button variant="ghost" size="sm" disabled={wallet.isFetching} onClick={() => { void wallet.refetch(); }}>Refresh balance</Button>
      </div>
      <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,0.86fr)]">
        <fieldset disabled={busy || applying} className="workspace-panel space-y-3 p-4 sm:p-5">
          <legend className="rounded-lg border bg-card px-3 py-1 text-sm font-bold">Choose a pack</legend>
          {creditPacks.map((pack) => (
            <label key={pack.quantity} className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-secondary/60">
              <input type="radio" name="pack" checked={selected === pack.quantity} onChange={() => setSelected(pack.quantity)} />
              <span className="flex-1 font-semibold">{pack.quantity.toLocaleString("en-IN")} credits</span>
              <strong>{formatRupees(pack.quantity * pack.ratePaise)}</strong>
            </label>
          ))}
          <label className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-secondary/60">
            <input type="radio" name="pack" checked={selected === "custom"} onChange={() => setSelected("custom")} />
            <span className="flex-1 font-semibold">1,001–5,000 credits</span>
            <strong>₹1 each</strong>
          </label>
          {selected === "custom" && (
            <div className="space-y-2">
              <Label htmlFor="custom-credits">Number of credits</Label>
              <Input id="custom-credits" type="number" min={1001} max={MAX_SELF_SERVE_CERTIFICATES}
                value={custom} onChange={(event) => setCustom(event.target.value)} aria-invalid={subtotal === null}
                aria-describedby={subtotal === null ? "custom-credits-error" : undefined} />
              {subtotal === null && <p id="custom-credits-error" className="text-sm text-destructive">Enter a whole number from 1,001 to 5,000.</p>}
            </div>
          )}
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
          </div>
          <div className="flex justify-between border-t pt-4 font-semibold"><span>Total</span><span>{total === null ? "—" : formatRupees(total)}</span></div>
          <Button variant="hero" className="w-full" disabled={total === null || needsCoupon || busy || applying || checkingPayment} onClick={startCheckout}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Pay securely
          </Button>
          {errorMessage && <p role="alert" className="text-sm text-destructive">{errorMessage}</p>}
          {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
        </section>
      </div>
      <p className="mt-6 text-sm text-muted-foreground">More than 5,000 credits?{" "}
        <a href={`mailto:${ENTERPRISE_EMAIL}?subject=Enterprise%20pricing`} className="font-medium text-foreground underline">Contact sales</a>
      </p>
    </div>
  );
};

export default Billing;
