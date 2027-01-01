import { ArrowRight, Mail } from "lucide-react";
import { Link } from "react-router-dom";
import { BrandingByPlan } from "@/components/BrandingByPlan";
import { Button } from "@/components/ui/button";
import { usePublicCoupons } from "@/hooks/use-public-coupons";
import {
  beforeLaunch,
  BRANDING_NOTE,
  COUPON_NOTE,
  creditPacks,
  ENTERPRISE_EMAIL,
  ENTERPRISE_NOTE,
  formatRupees,
  FREE_CERTIFICATES,
  GST_NOTE,
  LAUNCH_OFFER,
  launchOfferActive,
  workedExample,
} from "@/lib/pricing";
import { SectionMark } from "./SectionMark";

const row = "grid items-center gap-x-6 gap-y-1.5 border-b py-6 sm:grid-cols-[1.2fr_1fr_12rem]";
const amount = "font-heading text-[clamp(1.6rem,3vw,2.4rem)] font-semibold leading-tight tracking-[-0.015em]";
const rate = "font-mono text-xs font-semibold uppercase tracking-[0.08em] text-primary sm:text-right";

export function Pricing() {
  const { data: coupons } = usePublicCoupons();
  // The copy of this page saved at build time stays up after the dates change, so it always shows full prices.
  const offer = !import.meta.env.SSR && launchOfferActive();

  return (
    <section aria-labelledby="pricing" className="py-20 sm:py-28">
      <div className="page-width">
        <div className="mb-12 flex flex-wrap items-end justify-between gap-6">
          <div>
            <SectionMark>Pricing</SectionMark>
            <h2 id="pricing" tabIndex={-1} className="landing-title">Priced per certificate. <em>Proof included.</em></h2>
          </div>
          <div className="max-w-[23rem]">
            <p className="text-lg text-muted-foreground">
              {FREE_CERTIFICATES} free certificates every year, QR verification included. Every plan includes templates, bulk generation, and a QR code and code number on every certificate.
            </p>
            <Button asChild className="mt-5"><Link to="/login?mode=signup">Start free <ArrowRight aria-hidden="true" /></Link></Button>
          </div>
        </div>
        {(offer || import.meta.env.SSR || beforeLaunch()) && <p className="mb-4 font-bold">Launch offer: {LAUNCH_OFFER}. {COUPON_NOTE} Enterprise is priced separately and is not part of the offer.</p>}
        <ul className="border-t-2 border-foreground">
          {creditPacks.map(({ name, quantity, pricePaise, launchPaise, detail }) => {
            const paise = offer ? launchPaise : pricePaise;
            return (
              <li key={name} className={row}>
                <div>
                  <h3 className={amount}>{name}</h3>
                  <p className="text-muted-foreground">{quantity.toLocaleString("en-IN")} certificates. {detail}</p>
                </div>
                <p className={amount}>
                  {offer && <><span className="sr-only">Full price </span><s className="mr-2 text-base font-medium text-muted-foreground">{formatRupees(pricePaise)}</s><span className="sr-only">Launch price </span></>}
                  {formatRupees(paise)}
                </p>
                <p className={rate}>₹{(paise / quantity / 100).toFixed(2)} per certificate{offer && <span className="block tracking-normal">Launch offer until 18 Feb</span>}</p>
              </li>
            );
          })}
          <li className={row}>
            <h3 className={amount}>Enterprise</h3>
            <p className="text-muted-foreground">{ENTERPRISE_NOTE} Everything in Institute is included. Custom price, ₹4–₹5 each.</p>
            <Button variant="outline" asChild className="justify-self-start sm:justify-self-end">
              <a href={`mailto:${ENTERPRISE_EMAIL}?subject=Enterprise%20pricing`}><Mail aria-hidden="true" /> Contact sales</a>
            </Button>
          </li>
        </ul>
        <p className="mt-6 max-w-[44rem] text-muted-foreground"><strong className="text-foreground">Example.</strong> {workedExample(formatRupees(offer ? creditPacks[0].launchPaise : creditPacks[0].pricePaise))}</p>
        <p className="mb-4 mt-6 max-w-[44rem] text-muted-foreground"><strong className="text-foreground">Branding.</strong> {BRANDING_NOTE}</p>
        <BrandingByPlan />
        <p className="mt-6 max-w-[44rem] text-muted-foreground"><strong className="text-foreground">GST.</strong> {GST_NOTE}</p>
        <p className="mt-6 max-w-[44rem] text-muted-foreground">
          <strong className="text-foreground">Lifetime QR verification, no renewal fees.</strong> Every certificate, free or paid, stays verifiable for as long as Qertiva operates.
        </p>
        {!!coupons?.length && (
          <div className="mt-8">
            <h3 className="font-semibold">Public coupons</h3>
            <ul className="mt-3 space-y-2 break-words text-sm">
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
