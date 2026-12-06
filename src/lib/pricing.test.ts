import { describe, expect, it } from "vitest";
import { FREE_CERTIFICATES, quoteCreditPack } from "./pricing";

describe("certificate credits", () => {
  it("includes fifty free certificates", () => {
    expect(FREE_CERTIFICATES).toBe(50);
  });

  it.each([
    [100, 30_000],
    [500, 100_000],
    [1000, 150_000],
    [1001, 100_100],
    [5000, 500_000],
  ])("quotes a purchase of %i certificates in paise", (quantity, total) => {
    expect(quoteCreditPack(quantity)).toBe(total);
  });

  it.each([0, 99, 101, 999, 1000.5, 5001, NaN])("rejects unsupported purchase quantity %s", (quantity) => {
    expect(quoteCreditPack(quantity)).toBeNull();
  });
});
