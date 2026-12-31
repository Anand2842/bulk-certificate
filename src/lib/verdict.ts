/** A QR code can be copied onto another certificate, so every result asks the visitor to compare. It never vouches for the paper itself. */
export const compareDetails = "Check that the name, issuer, dates and code number here match the certificate you were given. If anything is different, ask the issuer.";

/** The words for each result in the first, quick answer (src/early-verify.ts). The page itself uses verify-languages.ts, which says the same. */
export function certificateVerdict(status: string) {
  switch (status) {
    case "active": return { active: true, title: "Record found — compare details", text: "This code matches a record from the issuer.", state: "Active" };
    case "revoked": return { active: false, title: "Certificate revoked", text: "The issuer has withdrawn this certificate.", state: "Revoked" };
    case "expired":
    case "ended": return { active: false, title: "Validity ended", text: "The validity of this certificate has ended. The record remains with the issuer.", state: "Validity ended" };
    case "reissued": return { active: false, title: "Certificate reissued", text: "This certificate was replaced. Ask the issuer for the current certificate.", state: "Certificate reissued" };
    default: return { active: false, title: `Certificate ${status}`, text: "", state: status };
  }
}

/** The date in India, wherever the certificate is checked. */
export const longDate = (value: string) => new Date(value).toLocaleDateString("en-GB", { year: "numeric", month: "long", day: "numeric", timeZone: "Asia/Kolkata" });

/** A code number is printed in capitals. A QR code's own code is used as it is. A pasted link, or a number copied with spaces or long dashes, still finds its certificate. */
export function lookupCode(entered: string) {
  const code = (entered.match(/\/verify\/([^/?#\s]+)/i)?.[1] ?? entered).replace(/\s+/g, "").replace(/[‐-―−]/g, "-");
  return /^(qrt|cert)-/i.test(code) ? code.toUpperCase() : code;
}
