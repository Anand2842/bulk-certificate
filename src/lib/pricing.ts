import { SUPPORT_EMAIL } from "./business";

/** Free certificates per organisation per year. free_allowance_state() in the database decides what is really given. */
export const FREE_CERTIFICATES = 100;
export const ENTERPRISE_EMAIL = SUPPORT_EMAIL;
/** Digits only, with the country code. Every WhatsApp link stays hidden until this is set. */
export const SUPPORT_WHATSAPP: string = import.meta.env.VITE_SUPPORT_WHATSAPP || "";
export const GST_NOTE = "No GST charged. The price shown is the total payable. You get a payment receipt, not a GST tax invoice.";

/** Launch month runs from 19 January 2027. quote_certificate_credits() in the database switches at the same moment. */
const launchOfferEnds = Date.parse("2027-02-19T00:00:00+05:30");

export const creditPacks = [
  { name: "Starter", quantity: 100, pricePaise: 99_900, launchPaise: 49_900, detail: "Workshops and small events." },
  { name: "Growth", quantity: 500, pricePaise: 399_900, launchPaise: 199_900, detail: "Training centres issuing every month." },
  { name: "Institute", quantity: 2000, pricePaise: 1_199_900, launchPaise: 599_900, detail: "Institutes and companies issuing at scale." },
] as const;

export const launchOfferActive = (now = Date.now()) => now < launchOfferEnds;

export function quoteCreditPack(quantity: number, now = Date.now()): number | null {
  const pack = creditPacks.find((option) => option.quantity === quantity);
  if (!pack) return null;
  return launchOfferActive(now) ? pack.launchPaise : pack.pricePaise;
}

export function formatRupees(paise: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: paise % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}
