/** What get_certificate_journey returns. Free and Starter get only the first two numbers. */
export type Journey = { full: false; issued: number; scans: number } | FullJourney;
type Counts = Record<string, number>;
export interface FullJourney {
  full: true; issued: number; delivered: number; opened: number; downloaded: number; shared: number; checked: number; shown: number; pressed: number;
  leads: number; admitted: number; shares: number; scans: number; platforms: Counts; devices: Counts; hours: Counts; courses: string[];
  scan_kinds: Record<"typed" | "qr_or_link" | "not_known" | "visitors" | "visitors_not_known", number>;
  places: { city: string | null; region: string | null; checks: number }[];
  months: { month: string; checks: number; shares: number; leads: number }[];
  emails: Record<"sent" | "delivered" | "opened" | "not_delivered", number>;
  introductions: Record<"shown" | "pressed" | "joined", number>;
}

const steps = [
  ["issued", "Issued"], ["delivered", "Delivered"], ["opened", "Opened by the recipient"], ["downloaded", "Downloaded"], ["shared", "Shared"],
  ["checked", "Checked by someone"], ["shown", "Offer seen"], ["pressed", "Offer pressed"], ["leads", "Enquiries"], ["admitted", "Admitted"],
] as const;

export const platformNames: Record<string, string> = { linkedin_post: "LinkedIn post", linkedin_profile: "LinkedIn profile", whatsapp: "WhatsApp", instagram_story: "Instagram story",
  instagram_post: "Instagram post", facebook: "Facebook", x: "X", telegram: "Telegram", other: "Other" };
const deviceNames: Record<string, string> = { phone: "Phone", tablet: "Tablet", computer: "Computer", other: "Other", not_known: "Not known" };

/** Each step with its share of the step before. Printed copies can be checked without being shared, so a step can be larger than the last: then there is no share to give. */
export function journeySteps(journey: FullJourney) {
  return steps.map(([key, name], index) => {
    const before = index ? journey[steps[index - 1][0]] : 0;
    return { key, name, count: journey[key], rate: before && journey[key] <= before ? journey[key] / before : null };
  });
}

const sorted = (counts: Counts, names: Record<string, string>) =>
  Object.entries(counts).map(([key, value]): [string, number] => [names[key] ?? key, value]).sort((a, b) => b[1] - a[1]);

/** Every number on the page, once. The screen and the spreadsheet are both made from this. */
export function journeyTables(journey: FullJourney) {
  const { typed, qr_or_link, not_known, visitors, visitors_not_known } = journey.scan_kinds;
  const known = (rows: [string, number][]) => rows.filter(([, value]) => value > 0);
  const hours = Array.from({ length: 6 }, (_, block): [string, number] => {
    const from = block * 4;
    return [`${String(from).padStart(2, "0")}:00 to ${String(from + 4).padStart(2, "0")}:00`, Array.from({ length: 4 }, (_, hour) => journey.hours[from + hour] ?? 0).reduce((sum, value) => sum + value, 0)];
  });
  return {
    kinds: known([["Scanned or opened from a link", qr_or_link], ["Code typed in", typed], ["Before this was recorded", not_known]]),
    visitors: known([["Different visitors", visitors], ["Repeat checks", Math.max(0, journey.scans - visitors_not_known - visitors)], ["Not known", visitors_not_known]]),
    devices: sorted(journey.devices, deviceNames),
    hours: hours.some(([, value]) => value) ? hours : [],
    places: journey.places.map(({ city, region, checks }): [string, number] => [[city, region].filter(Boolean).join(", ") || "Places with fewer than three checks", checks]),
    platforms: sorted(journey.platforms, platformNames),
    emails: journey.emails.sent ? [["Sent", journey.emails.sent], ["Delivered", journey.emails.delivered], ["Opened", journey.emails.opened], ["Did not arrive", journey.emails.not_delivered]] as [string, number][] : [],
    introductions: known([["Saw it", journey.introductions.shown], ["Pressed it", journey.introductions.pressed], ["Joined Qertiva from it", journey.introductions.joined]]),
  };
}

export function journeyCsvRows(journey: FullJourney): (string | number)[][] {
  const tables = journeyTables(journey);
  const names: Record<keyof typeof tables, string> = { kinds: "How it was checked", visitors: "Visitors", devices: "Device", hours: "Time of day, India", places: "Place", platforms: "Shared on", emails: "Emails", introductions: "Line about issuing certificates" };
  return [["Section", "Item", "Number"], ["Total", "Checks", journey.scans], ["Total", "Shares", journey.shares],
    ...journeySteps(journey).map(({ name, count }) => ["Journey", name, count]),
    ...(Object.keys(names) as (keyof typeof tables)[]).flatMap((key) => tables[key].map(([item, value]) => [names[key], item, value])),
    ...journey.months.flatMap(({ month, checks, shares, leads }) => [["Month checks", month.slice(0, 7), checks], ["Month shares", month.slice(0, 7), shares], ["Month enquiries", month.slice(0, 7), leads]])];
}
