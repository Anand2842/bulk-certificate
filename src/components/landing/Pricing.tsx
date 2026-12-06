import { ArrowRight, Check, Mail } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { usePublicCoupons } from "@/hooks/use-public-coupons";
import {
  creditPacks,
  ENTERPRISE_EMAIL,
  formatRupees,
  FREE_CERTIFICATES,
  MAX_SELF_SERVE_CERTIFICATES,
} from "@/lib/pricing";

export function Pricing() {
  const { data: coupons } = usePublicCoupons();

  return (
    <section id="pricing" aria-labelledby="pricing-title" className="scroll-mt-24 border-y bg-[#eee7fc] py-12 sm:py-16">
      <div className="page-width">
        <div className="max-w-2xl">
          <h2 id="pricing-title" className="text-3xl font-extrabold tracking-tight sm:text-5xl">
            Your first {FREE_CERTIFICATES} certificates are free.
          </h2>
          <p className="mt-4 text-muted-foreground">
            One credit issues one certificate. Buy a pack when you need more.
          </p>
          <Button variant="hero" asChild className="mt-6">
            <Link to="/login?mode=signup">Create an account <ArrowRight className="h-4 w-4" /></Link>
          </Button>
        </div>
        <div className="mt-9 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {creditPacks.map(({ quantity, ratePaise }) => (
            <div key={quantity} className="rounded-2xl border bg-card p-5">
              <p className="text-sm font-medium">{quantity.toLocaleString("en-IN")} certificates</p>
              <p className="mt-3 text-3xl font-semibold tracking-tight">{formatRupees(quantity * ratePaise)}</p>
              <p className="mt-1 text-sm text-muted-foreground">{formatRupees(ratePaise)} per certificate</p>
            </div>
          ))}
          <div className="rounded-xl border bg-card p-5">
            <p className="text-sm font-medium">1,001–{MAX_SELF_SERVE_CERTIFICATES.toLocaleString("en-IN")} certificates</p>
            <p className="mt-3 text-3xl font-semibold tracking-tight">{formatRupees(100)}</p>
            <p className="mt-1 text-sm text-muted-foreground">per certificate</p>
          </div>
        </div>
        <div className="mt-5 flex flex-col items-start justify-between gap-4 rounded-xl border bg-card p-5 sm:flex-row sm:items-center">
          <div>
            <p className="font-semibold">Need more than 5,000 certificates?</p>
            <p className="mt-1 text-sm text-muted-foreground">Talk to us about enterprise pricing.</p>
          </div>
          <Button variant="outline" asChild>
            <a href={`mailto:${ENTERPRISE_EMAIL}?subject=Enterprise%20pricing`}><Mail className="h-4 w-4" /> Contact sales</a>
          </Button>
        </div>
        <p className="mt-5 flex items-center gap-2 text-sm text-muted-foreground">
          <Check className="h-4 w-4 shrink-0 text-primary" /> Credits include QR verification.
        </p>
        {!!coupons?.length && (
          <div className="mt-8">
            <h3 className="font-semibold">Public coupons</h3>
            <ul className="mt-3 space-y-2 text-sm">
              {coupons.map((coupon) => (
                <li key={coupon.code}><strong>{coupon.code}</strong> · {coupon.discount_percent}% off credit packs</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
