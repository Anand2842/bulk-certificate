import { dateLocale, fillText, type LanguageCode } from "../../supabase/functions/_shared/languages.ts";
import { reportLabel } from "./report-labels";

/** What get_certificate_journey returns. Free and Starter get only three totals. */
export type Journey = { full: false; issued: number; scans: number; shares: number } | FullJourney;
/** What Qertiva's own card or line brought. `joined` is missing for fewer than three people, and for anything less than all certificates. */
export type Introductions = { shown: number; pressed: number; joined: number | null };
type Counts = Record<string, number>;
export interface FullJourney {
  full: true; issued: number; delivered: number; opened: number; downloaded: number; shared: number; checked: number; shown: number; pressed: number;
  leads: number; admitted: number; shares: number; scans: number; platforms: Counts; devices: Counts; hours: Counts; courses: string[]; branches: string[];
  scan_kinds: Record<"typed" | "qr_or_link" | "not_known" | "visitors" | "visitors_not_known", number>;
  places: { city: string | null; region: string | null; checks: number }[];
  months: { month: string; checks: number; shares: number; leads: number }[];
  emails: Record<"sent" | "delivered" | "opened" | "not_delivered", number>;
  introductions: Introductions;
}

export type Sharer = { id: string; recipient_name: string; course: string | null; shares: number; checks: number; leads: number };
export const groupColumns = { issued: "Issued", delivered: "Delivered", opened: "Opened", downloaded: "Downloaded", shared: "Shared", checked: "Scanned", scans: "Scans", pressed: "Offer pressed", leads: "Enquiries", admitted: "Admitted" } as const;
export type Group = Record<keyof typeof groupColumns, number> & { name: string };
export const comparisons = { batch: "Batches", course: "Courses", template: "Templates", month: "Months", branch: "Branches" } as const;
/** One month's certificates after 30 days. Too few, or too early, and the database sends no result. */
export type Cohort = { month: string; issued: number } & ({ state: "small" | "early" } | { state: "ready"; opened: number; shared: number; checked: number; leads: number });
export const cohortColumns = { opened: "Opened", shared: "Shared", checked: "Scanned", leads: "Enquiries" } as const;
export const cohortNote = { small: "Fewer than 20 certificates, so there is no fair result", early: "The 30 days are not over yet" } as const;

/** Shares of certificates, yours and the middle issuer's. Empty until enough similar issuers exist. */
export type Benchmark = { organizations: number; shared: number; checked: number; mine: { shared: number; checked: number } };

export const percent = (value: number) => `${(value * 100).toLocaleString("en-IN", { maximumFractionDigits: 1 })}%`;
export const monthName = (day: string, language: LanguageCode = "en") => new Date(`${day}T00:00:00Z`).toLocaleDateString(language === "en" ? "en-IN" : dateLocale(language), { month: "long", year: "numeric", timeZone: "UTC" });

const steps = [
  ["issued", "Issued"], ["delivered", "Delivered"], ["opened", "Opened by the recipient"], ["downloaded", "Downloaded"], ["shared", "Shared"],
  ["checked", "Scanned by someone"], ["shown", "Offer seen"], ["pressed", "Offer pressed"], ["leads", "Enquiries"], ["admitted", "Admitted"],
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

const sorted = (counts: Counts, names: Record<string, string>, language: LanguageCode) =>
  Object.entries(counts).map(([key, value]): [string, number] => [names[key] ? reportLabel(names[key], language) : key, value]).sort((a, b) => b[1] - a[1]);

/** Every number on the page, once. The screen and the spreadsheet are both made from this. */
export function journeyTables(journey: FullJourney, language: LanguageCode = "en") {
  const label = (text: string) => reportLabel(text, language);
  const { typed, qr_or_link, not_known, visitors, visitors_not_known } = journey.scan_kinds;
  const known = (rows: [string, number][]) => rows.filter(([, value]) => value > 0).map(([name, value]): [string, number] => [label(name), value]);
  const hours = Array.from({ length: 6 }, (_, block): [string, number] => {
    const from = block * 4;
    return [fillText(label("{from} to {to}"), { from: `${String(from).padStart(2, "0")}:00`, to: `${String(from + 4).padStart(2, "0")}:00` }), Array.from({ length: 4 }, (_, hour) => journey.hours[from + hour] ?? 0).reduce((sum, value) => sum + value, 0)];
  });
  return {
    kinds: known([["Scanned or opened from a link", qr_or_link], ["Code typed in", typed], ["Before this was recorded", not_known]]),
    visitors: known([["Different visitors", visitors], ["Repeat checks", Math.max(0, journey.scans - visitors_not_known - visitors)], ["Not known", visitors_not_known]]),
    devices: sorted(journey.devices, deviceNames, language),
    hours: hours.some(([, value]) => value) ? hours : [],
    places: journey.places.map(({ city, region, checks }): [string, number] => [[city, region].filter(Boolean).join(", ") || label("Places with fewer than three scans"), checks]),
    platforms: sorted(journey.platforms, platformNames, language),
    emails: journey.emails.sent ? [["Sent", journey.emails.sent], ["Delivered", journey.emails.delivered], ["Opened", journey.emails.opened], ["Did not arrive", journey.emails.not_delivered]].map(([name, value]): [string, number] => [label(String(name)), Number(value)]) : [],
    introductions: known([["Saw it", journey.introductions.shown], ["Pressed it", journey.introductions.pressed], ["Joined Qertiva from it", journey.introductions.joined ?? 0]]),
  };
}

/** The file holds what the page shows: the choices, every number, and the same percentages. Its words can be in any signed-off language. */
export function reportCsvRows({ journey, chosen, sharers, compared, cohorts, benchmark, language = "en" }: {
  journey: FullJourney; chosen: [string, string][]; sharers: Sharer[]; compared?: { by: keyof typeof comparisons; groups: Group[] }; cohorts: Cohort[]; benchmark?: Benchmark | null; language?: LanguageCode;
}): (string | number)[][] {
  const label = (text: string) => reportLabel(text, language);
  const tables = journeyTables(journey, language);
  const names: Record<keyof typeof tables, string> = { kinds: "How people check", visitors: "Visitors", devices: "Devices", hours: "Time of day, India", places: "Places", platforms: "Shared on", emails: "Emails", introductions: "Line about issuing certificates" };
  const rate = (value: number, of: number) => of ? percent(value / of) : "";
  return [["Section", "Item", "Number", "Share"].map(label),
    ...chosen.map(([name, value]) => [label("Chosen"), label(name), value, ""]),
    ...[["Scans", journey.scans], ["Enquiries", journey.leads], ["Admissions", journey.admitted]].map(([name, value]) => [label("Total"), label(String(name)), value, ""]),
    ...journeySteps(journey).map(({ name, count, rate: share }) => [label("From certificate to admission"), label(name), count, share === null ? "" : percent(share)]),
    ...(Object.keys(names) as (keyof typeof tables)[]).flatMap((key) => tables[key].map(([item, value]) => [label(names[key]), item, value, ""])),
    ...journey.months.flatMap(({ month, checks, shares, leads }) => [["Scans", checks], ["Shares", shares], ["Enquiries", leads]].map(([name, value]) => [`${label("Month by month")}: ${monthName(month, language)}`, label(String(name)), value, ""])),
    ...sharers.flatMap(({ recipient_name, shares, checks, leads }) => [["Shares", shares], ["Scans", checks], ["Enquiries", leads]].map(([name, value]) => [`${label("People who bring you visitors")}: ${recipient_name}`, label(String(name)), value, ""])),
    ...(compared?.groups ?? []).flatMap((group) => (Object.keys(groupColumns) as (keyof typeof groupColumns)[]).map((key) =>
      [`${label(comparisons[compared!.by])}: ${group.name}`, label(groupColumns[key]), group[key], key === "shared" || key === "checked" ? rate(group[key], group.issued) : ""])),
    ...cohorts.flatMap((cohort): (string | number)[][] => {
      const section = `${label("After 30 days")}: ${monthName(cohort.month, language)}`;
      return [[section, label("Issued"), cohort.issued, ""], ...(cohort.state === "ready"
        ? (Object.keys(cohortColumns) as (keyof typeof cohortColumns)[]).map((key) => [section, label(cohortColumns[key]), cohort[key], key === "leads" ? "" : rate(cohort[key], cohort.issued)])
        : [[section, label(cohortNote[cohort.state]), "", ""]])];
    }),
    ...(benchmark ? [["Shared, you", benchmark.mine.shared], ["Shared, the middle issuer", benchmark.shared], ["Scanned, you", benchmark.mine.checked], ["Scanned, the middle issuer", benchmark.checked]]
      .map(([name, share]) => [label("Issuers of your size"), label(String(name)), "", percent(Number(share))]) : [])];
}
