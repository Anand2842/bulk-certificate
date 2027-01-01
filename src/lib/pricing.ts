import { SUPPORT_EMAIL } from "./business";

/** Free certificates per organisation per year. free_allowance_state() in the database decides what is really given. */
export const FREE_CERTIFICATES = 100;
export const ENTERPRISE_EMAIL = SUPPORT_EMAIL;
/** Digits only, with the country code. Every WhatsApp link stays hidden until this is set. */
export const SUPPORT_WHATSAPP: string = import.meta.env.VITE_SUPPORT_WHATSAPP || "";
export const GST_NOTE = "No GST charged — price shown is the total payable. You get a payment receipt, not a GST tax invoice.";
export const BRANDING_NOTE = "On Free and Starter, Qertiva’s name appears in small print under the QR code, on the verification page and in emails to recipients. From Growth upwards, only your name appears there. On every plan, links use Qertiva’s web address and code numbers start with QRT. Certificates issued before you upgrade keep their small print.";

/** The launch offer. quote_certificate_credits() in the database switches at the same moments. */
const launchOfferStarts = Date.parse("2027-01-19T00:00:00+05:30");
const launchOfferEnds = Date.parse("2027-02-19T00:00:00+05:30");
export const LAUNCH_OFFER_DATES = "19 January to 18 February 2027";

export const creditPacks = [
  { name: "Starter", quantity: 100, pricePaise: 99_900, launchPaise: 49_900, detail: "Workshops and small events." },
  { name: "Growth", quantity: 500, pricePaise: 399_900, launchPaise: 199_900, detail: "Training centres issuing every month. Qertiva’s name comes off, with full analytics and monthly reports." },
  { name: "Institute", quantity: 2000, pricePaise: 1_199_900, launchPaise: 599_900, detail: "Institutes and companies issuing at scale. Everything in Growth." },
] as const;

const [starter, growth, institute] = creditPacks;
/** What the launch offer is, in the same words everywhere. */
export const LAUNCH_OFFER = `50% off ${starter.name}, ${growth.name} and ${institute.name}, rounded down to ${formatRupees(starter.launchPaise)}, ${formatRupees(growth.launchPaise)} and ${formatRupees(institute.launchPaise)}, from ${LAUNCH_OFFER_DATES}`;
export const COUPON_NOTE = "Coupons cannot be used with the launch offer.";
/** What Enterprise sells. Never sell it on price: during the launch offer Institute costs less for each certificate. */
export const ENTERPRISE_NOTE = "For programmes of 10,000 or more certificates. We agree the scope with you, plan how the work is split into batches, and support your team while they are issued.";

/** The worked example on the pricing page. `price` is what one Starter pack costs. */
export function workedExample(price: string) {
  const people = 150, extra = people - FREE_CERTIFICATES;
  return `A course with ${people} people: ${FREE_CERTIFICATES} certificates are free and ${extra} need credits. One ${starter.name} pack of ${starter.quantity} covers them, so you pay ${price} in total and keep ${starter.quantity - extra} credits for next time.`;
}

/** The announcement on the home page takes itself down when launch day starts in India. */
export const beforeLaunch = (now = Date.now()) => now < launchOfferStarts;

export const launchOfferActive = (now = Date.now()) => now >= launchOfferStarts && now < launchOfferEnds;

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
