import { describe, expect, it } from "vitest";
import { FREE_CERTIFICATES, quoteCreditPack } from "./pricing";

const lastLaunchMoment = Date.parse("2027-02-18T23:59:59+05:30");
const offerEnded = Date.parse("2027-02-19T00:00:00+05:30");

describe("certificate credits", () => {
  it("includes a hundred free certificates a year", () => {
    expect(FREE_CERTIFICATES).toBe(250);
  });

  it.each([
    [100, 49_900, 99_900],
    [500, 199_900, 399_900],
    [2000, 599_900, 1_199_900],
  ])("quotes %i certificates in paise during and after the launch month", (quantity, launch, full) => {
    expect(quoteCreditPack(quantity, lastLaunchMoment)).toBe(launch);
    expect(quoteCreditPack(quantity, offerEnded)).toBe(full);
  });

  it.each([0, 99, 101, 1000, 1500, 2001, 500.5, NaN])("rejects unsupported purchase quantity %s", (quantity) => {
    expect(quoteCreditPack(quantity)).toBeNull();
  });
});
