import { describe, expect, it } from "vitest";
import { journeyCsvRows, journeySteps, journeyTables, type FullJourney } from "./journey";

const journey: FullJourney = {
  full: true, issued: 200, delivered: 180, opened: 90, downloaded: 60, shared: 30, checked: 120, shown: 100, pressed: 20, leads: 10, admitted: 3, shares: 41, scans: 300,
  platforms: { whatsapp: 30, linkedin_post: 11 }, devices: { phone: 250, not_known: 50 }, hours: { 0: 10, 9: 40, 11: 5, 23: 2 }, courses: [],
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
    expect(tables.places[1][0]).toBe("Places with fewer than three checks");
  });
  it("writes the same numbers to the spreadsheet as to the screen", () => {
    const rows = journeyCsvRows(journey);
    for (const { name, count } of journeySteps(journey)) expect(rows).toContainEqual(["Journey", name, count]);
    for (const table of Object.values(journeyTables(journey))) for (const [item, value] of table) expect(rows.some((row) => row[1] === item && row[2] === value)).toBe(true);
    expect(rows).toContainEqual(["Total", "Checks", 300]);
  });
});
