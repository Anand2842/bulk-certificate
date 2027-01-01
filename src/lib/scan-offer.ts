/** An issuer's own offer on its verification page, as a visitor sees it. */
export interface PublicOffer {
  headline: string;
  line: string | null;
  image_url: string | null;
  fee: string | null;
  starts_on: string | null;
  city: string | null;
  action: "form" | "whatsapp" | "call" | "link";
  phone: string | null;
  url: string | null;
}

export const offerReasons = {
  false_promise: "It promises something false",
  not_a_course: "It has nothing to do with this certificate",
  offensive: "It is offensive",
  pretends_to_be_someone: "It pretends to be someone else",
  other: "Something else",
};

/** What the database refuses, in its own words (offer_problem). */
export const offerRules = [
  "An offer cannot promise a job, income, admission or result.",
  "An offer cannot sell qualifications or help with cheating.",
  "An offer cannot make medical or money promises.",
  "An offer cannot be for network marketing.",
  "An offer cannot look like part of the verification result or name Qertiva.",
];

export const whatsAppLink = (phone: string, headline: string) =>
  `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(`Hello, I saw “${headline}” on a certificate page and would like to know more.`)}`;

/** Lets the issuer's own analytics recognise the visit. Labels already in the address are kept. */
export function offerLink(address: string, campaign = "offer") {
  let url: URL;
  try { url = new URL(address); } catch { return undefined; }
  if (url.protocol !== "https:") return undefined;
  for (const [key, value] of [["utm_source", "certificate"], ["utm_medium", "verification_page"], ["utm_campaign", campaign]]) {
    if (!url.searchParams.has(key)) url.searchParams.set(key, value);
  }
  return url.href;
}
