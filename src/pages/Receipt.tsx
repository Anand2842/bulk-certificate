import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { Printer } from "lucide-react";
import { Brand } from "@/components/Brand";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { PAID_TO } from "@/lib/business";
import { loadCreditOrders, receiptNumber } from "@/lib/credit-orders";
import { creditPacks, formatRupees } from "@/lib/pricing";
import { longDate } from "@/lib/usage";

/** A payment receipt to print or save as a PDF. It is not a tax invoice. */
const Receipt = () => {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const orders = useQuery({ queryKey: ["credit-orders", user?.id], enabled: Boolean(user), queryFn: loadCreditOrders });
  const order = orders.data?.find((item) => item.id === id);

  if (orders.isPending) return <p role="status" className="p-8 text-sm text-muted-foreground">Loading receipt…</p>;
  if (!order) {
    return <p role="alert" className="p-8 text-sm">{orders.isError ? "Could not load this receipt. Refresh the page to try again." : "This receipt is not available."} <Link className="underline" to="/billing">Back to credits</Link></p>;
  }

  const pack = creditPacks.find(({ quantity }) => quantity === order.quantity);
  const rows: [string, string][] = [
    ["Receipt number", receiptNumber(order)],
    ["Paid on", longDate(order.paid_at!)],
    ["Paid by", user?.email ?? ""],
    ["Paid to", PAID_TO],
    ["Payment reference (payment ID)", order.payment_id ?? ""],
    ["Item", `${pack ? `${pack.name} pack, ` : ""}${order.quantity.toLocaleString("en-IN")} certificate credits`],
    ...(order.coupon_code ? [["Coupon", order.coupon_code] as [string, string]] : []),
    ["Total paid", formatRupees(order.amount_paise)],
    ...order.refunds.filter(({ status }) => status !== "failed").map((refund): [string, string] =>
      [refund.status === "processed" ? `Refunded on ${longDate(refund.created_at)}` : "Refund on its way", formatRupees(refund.amount_paise)]),
  ];

  return (
    <main className="mx-auto max-w-2xl space-y-8 p-6 sm:p-10">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Button variant="outline" asChild><Link to="/billing">Back to credits</Link></Button>
        <Button onClick={() => window.print()}><Printer /> Print or save as PDF</Button>
      </div>
      <section className="space-y-6 rounded-[20px] border bg-card p-6 sm:p-8 print:border-0 print:p-0">
        <Brand />
        <h1 className="text-3xl font-extrabold tracking-tight">Payment receipt</h1>
        <dl className="divide-y text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 py-2.5">
              <dt className="text-muted-foreground">{label}</dt><dd className="break-all text-right font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        {order.payment_id?.startsWith("pay_mock") && <p className="text-sm font-bold">Test payment. No money was taken.</p>}
        <p className="text-sm text-muted-foreground">This receipt confirms payment. It is not a GST tax invoice, and no GST was charged.</p>
      </section>
    </main>
  );
};

export default Receipt;
