/** The words for each result. The verification page and its first, quick answer (src/early-verify.ts) both use them. */
export function certificateVerdict(status: string) {
  switch (status) {
    case "active": return { genuine: true, title: "Verified genuine", text: "This certificate is genuine." };
    case "revoked": return { genuine: false, title: "Certificate revoked", text: "The issuer has withdrawn this certificate." };
    case "expired":
    case "ended": return { genuine: false, title: "Validity ended", text: "This certificate was genuine. Its validity has ended. The record remains with the issuer." };
    case "reissued": return { genuine: false, title: "Certificate reissued", text: "This certificate was replaced. Ask the issuer for the current certificate." };
    default: return { genuine: false, title: `Certificate ${status}`, text: "" };
  }
}

/** The date in India, wherever the certificate is checked. */
export const longDate = (value: string) => new Date(value).toLocaleDateString("en-GB", { year: "numeric", month: "long", day: "numeric", timeZone: "Asia/Kolkata" });

/** A code number is printed in capitals. A QR code's own code is used as it is. */
export function lookupCode(code: string) {
  const trimmed = code.trim();
  return /^(qrt|cert)-/i.test(trimmed) ? trimmed.toUpperCase() : trimmed;
}
