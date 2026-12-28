import { describe, expect, it } from "vitest";
import { certificateBadgeFileName, certificateShareText } from "./certificate-share-kit";
import { certificateShareLink } from "./verify-link";

describe("certificate share kit", () => {
  const origin = "https://verify.example.test";
  const link = origin + "/verify/token";

  it("keeps opaque tokens in one segment of the public verification URL", () => {
    expect(certificateShareLink(origin + "/dashboard", "token/?#% space")).toBe(origin + "/verify/token%2F%3F%23%25%20space");
  });

  it("builds status-check text from the public issuer name and link", () => {
    expect(certificateShareText("  Example\n Academy  ", link))
      .toBe("Check the current status of this certificate from Example Academy.\n" + link);
    expect(certificateShareText(" \t", link))
      .toBe("Check the current status of this certificate from the issuer.\n" + link);
  });

  it("uses a short, filesystem-safe issuer badge filename", () => {
    expect(certificateBadgeFileName("..// Académie: North? ")).toBe("verified-by-academie-north.png");
    expect(certificateBadgeFileName("विद्या")).toBe("verified-by-issuer.png");
    expect(certificateBadgeFileName("A".repeat(60))).toBe(`verified-by-${"a".repeat(48)}.png`);
  });
});
