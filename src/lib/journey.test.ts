import { describe, expect, it } from "vitest";
import { cohortNote, groupColumns, journeySteps, journeyTables, percent, reportCsvRows, type FullJourney, type Group } from "./journey";
import { languages } from "./verify-languages";

const journey: FullJourney = {
  full: true, issued: 200, delivered: 180, opened: 90, downloaded: 60, shared: 30, checked: 120, shown: 100, pressed: 20, leads: 10, admitted: 3, shares: 41, scans: 300,
  platforms: { whatsapp: 30, linkedin_post: 11 }, devices: { phone: 250, not_known: 50 }, hours: { 0: 10, 9: 40, 11: 5, 23: 2 }, courses: [], branches: [],
  scan_kinds: { typed: 40, qr_or_link: 260, not_known: 0, visitors: 150, visitors_not_known: 20 },
  places: [{ city: "Pune", region: "Maharashtra", checks: 90 }, { city: null, region: null, checks: 4 }],
  months: [{ month: "2027-01-01", checks: 300, shares: 41, leads: 10 }],
  emails: { sent: 200, delivered: 180, opened: 90, not_delivered: 20 }, introductions: { shown: 12, pressed: 2, joined: 1 },
};

describe("the certificate report", () => {
  it("gives each step's share of the one before, and none where a step is larger", () => {
    const rates = Object.fromEntries(journeySteps(journey).map(({ key, rate }) => [key, rate]));
    expect(rates.issued).toBeNull();
    expect(rates.opened).toBe(0.5);
    expect(rates.checked).toBeNull(); // 120 checked, 30 shared
    expect(rates.admitted).toBe(0.3);
  });
  it("divides by nothing safely", () => {
    const empty = { ...journey, issued: 0, delivered: 0, opened: 0, downloaded: 0, shared: 0, checked: 0, shown: 0, pressed: 0, leads: 0, admitted: 0 };
    expect(journeySteps(empty).every(({ rate }) => rate === null)).toBe(true);
  });
  it("accounts for every check, and groups the hours without losing any", () => {
    const tables = journeyTables(journey);
    const sum = (rows: [string, number][]) => rows.reduce((total, [, value]) => total + value, 0);
    expect(sum(tables.kinds)).toBe(300);
    expect(sum(tables.visitors)).toBe(300);
    expect(sum(tables.hours)).toBe(57);
    expect(tables.places[1][0]).toBe("Places with fewer than three scans");
  });
  const group: Group = { name: "Pune", issued: 50, delivered: 40, opened: 30, downloaded: 20, shared: 10, checked: 25, scans: 90, pressed: 8, leads: 5, admitted: 2 };
  const report: Parameters<typeof reportCsvRows>[0] = { journey, chosen: [["Course", "Tally"]], sharers: [{ id: "1", recipient_name: "Asha", course: null, shares: 4, checks: 9, leads: 1 }], compared: { by: "branch", groups: [group] },
    cohorts: [{ month: "2026-10-01", issued: 40, state: "ready", opened: 30, shared: 10, checked: 20, leads: 3 }, { month: "2026-11-01", issued: 4, state: "small" }], benchmark: { organizations: 20, shared: 0.12, checked: 0.3, mine: { shared: 0.1, checked: 0.5 } } };
  const rows = reportCsvRows(report);
  it("saves the same file in another language: every word changes and no number does", () => {
    const kept = new Set<string | number>(["WhatsApp", "Tally", "Pune, Maharashtra"]); // names, as typed
    for (const { code, signedOff } of languages) {
      const translated = reportCsvRows({ ...report, language: code });
      if (code === "en") expect(signedOff && translated).toEqual(rows);
      else {
        expect(translated.map((row) => row.slice(2)).slice(1)).toEqual(rows.map((row) => row.slice(2)).slice(1));
        for (const [index, row] of translated.entries()) for (const [column, value] of row.slice(0, 2).entries()) {
          if (!kept.has(value)) expect(value, `${code} ${rows[index][column]}`).not.toBe(rows[index][column]);
        }
        expect(JSON.stringify(translated)).not.toMatch(/January|October|November|Scans|Shared|undefined|\{/);
      }
    }
  });
  it("writes the same numbers to the file as to the screen", () => {
    for (const { name, count, rate } of journeySteps(journey)) expect(rows).toContainEqual(["From certificate to admission", name, count, rate === null ? "" : percent(rate)]);
    for (const table of Object.values(journeyTables(journey))) for (const [item, value] of table) expect(rows.some((row) => row[1] === item && row[2] === value)).toBe(true);
    for (const row of [["Chosen", "Course", "Tally", ""], ["Total", "Scans", 300, ""], ["Month by month: January 2027", "Enquiries", 10, ""], ["People who bring you visitors: Asha", "Scans", 9, ""]]) expect(rows).toContainEqual(row);
    for (const [key, name] of Object.entries(groupColumns)) expect(rows.some((row) => row[0] === "Branches: Pune" && row[1] === name && row[2] === group[key as keyof typeof groupColumns])).toBe(true);
    expect(rows).toContainEqual(["Branches: Pune", "Scanned", 25, "50%"]);
    expect(rows).toContainEqual(["Issuers of your size", "Scanned, the middle issuer", "", "30%"]);
    expect(rows.every((row) => row.length === 4)).toBe(true);
  });
  it("gives no result for a month that is too small", () => {
    expect(rows).toContainEqual(["After 30 days: October 2026", "Shared", 10, "25%"]);
    expect(rows.filter(([section]) => section === "After 30 days: November 2026")).toEqual([["After 30 days: November 2026", "Issued", 4, ""], ["After 30 days: November 2026", cohortNote.small, "", ""]]);
  });
});
