import { describe, expect, it, vi } from "vitest";
import { creditUse, hasGrowthPlan, longDate, usagePrompt, type CertificateUsage } from "./usage";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const usage = (changes: Partial<CertificateUsage> = {}): CertificateUsage => ({
  plan: "free", state: "open", free_limit: 100, free_used: 0, free_left: 100, resets_at: "2028-01-19T06:00:00Z", paid_left: 0, available: 100, ...changes,
});

describe("upgrade prompt", () => {
  it.each([[0, undefined], [79, undefined], [80, "near"], [99, "near"], [100, "full"]])("after %i of 100 free certificates", (free_used, level) => {
    expect(usagePrompt(usage({ free_used }))?.level).toBe(level);
  });

  it("says when the next free certificates arrive", () => {
    expect(usagePrompt(usage({ free_used: 100 }))?.text).toBe("You have used all 100 free certificates for this year. You get 100 more on 19 January 2028.");
    expect(usagePrompt(usage({ free_used: 99 }))?.text).toContain("1 free certificate left this year.");
  });

  it("stays quiet for people with bought credits and for accounts being checked", () => {
    expect(usagePrompt(usage({ free_used: 100, paid_left: 5 }))).toBeNull();
    expect(usagePrompt(usage({ free_used: 25, free_limit: 25, state: "review" }))).toBeNull();
  });
});

describe("what issuing uses", () => {
  it("takes free certificates before bought credits", () => {
    expect(creditUse(usage({ free_left: 40, paid_left: 100 }), 60)).toEqual({ free: 40, paid: 20, freeAfter: 0, paidAfter: 80 });
    expect(creditUse(usage({ free_left: 40, paid_left: 100 }), 10)).toEqual({ free: 10, paid: 0, freeAfter: 30, paidAfter: 100 });
  });
});

describe("what a plan opens", () => {
  it.each([["free", false], ["starter", false], ["growth", true], ["institute", true], ["enterprise", true]] as const)("%s", (plan, opens) => {
    expect(hasGrowthPlan(usage({ plan }))).toBe(opens);
  });
});

it("gives the date in India", () => {
  expect(longDate("2027-01-31T23:59:59+05:30")).toBe("31 January 2027");
  expect(longDate("2027-02-01T00:30:00+05:30")).toBe("1 February 2027");
});
