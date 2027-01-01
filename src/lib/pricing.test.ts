import { describe, expect, it } from "vitest";
import { beforeLaunch, FREE_CERTIFICATES, launchOfferActive, quoteCreditPack } from "./pricing";

/** supabase/tests/database/launch-offer.test.sql checks the same moments at checkout. */
const moments: [string, string, boolean][] = [
  ["weeks before", "2027-01-01T12:00:00+05:30", false],
  ["the day before", "2027-01-18T12:00:00+05:30", false],
  ["the last moment before", "2027-01-18T23:59:59.999+05:30", false],
  ["the first moment", "2027-01-19T00:00:00+05:30", true],
  ["the first day", "2027-01-19T12:00:00+05:30", true],
  ["the last day", "2027-02-18T12:00:00+05:30", true],
  ["the last moment", "2027-02-18T23:59:59.999+05:30", true],
  ["the first moment after", "2027-02-19T00:00:00+05:30", false],
  ["the day after", "2027-02-19T12:00:00+05:30", false],
];

describe("certificate credits", () => {
  it("includes a hundred free certificates a year", () => {
    expect(FREE_CERTIFICATES).toBe(100);
  });

  it("takes the launch announcement down when 19 January starts in India", () => {
    expect(beforeLaunch(Date.parse("2027-01-18T23:59:59+05:30"))).toBe(true);
    expect(beforeLaunch(Date.parse("2027-01-19T00:00:00+05:30"))).toBe(false);
  });

  it.each(moments)("charges the right price %s (%s)", (_, time, offer) => {
    const now = Date.parse(time);
    expect(launchOfferActive(now)).toBe(offer);
    expect([100, 500, 2000].map((quantity) => quoteCreditPack(quantity, now))).toEqual(offer ? [49_900, 199_900, 599_900] : [99_900, 399_900, 1_199_900]);
    expect(quoteCreditPack(10_000, now)).toBeNull(); // Enterprise is never in the offer.
  });

  it.each([0, 99, 101, 1000, 1500, 2001, 500.5, NaN])("rejects unsupported purchase quantity %s", (quantity) => {
    expect(quoteCreditPack(quantity)).toBeNull();
  });
});
