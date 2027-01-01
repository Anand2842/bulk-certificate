import { describe, expect, it } from "vitest";
import { linkedInFields, linkedInProfileUrl, linkedInShareUrl } from "./LinkedInShare";

const certificate = { issuer: "आदर्श Institute", issuedAt: "2027-01-19T06:00:00Z", code: "QRT-2027-AB12", link: "https://site.example/verify/a?b=c&d" };

describe("LinkedIn details", () => {
  it("lists what LinkedIn's form asks for", () => {
    expect(linkedInFields({ ...certificate, title: "Tally Prime" })).toEqual([
      ["Name", "Tally Prime"], ["Issuing organisation", "आदर्श Institute"], ["Issue date", "January 2027"],
      ["Credential ID", "QRT-2027-AB12"], ["Credential URL", certificate.link],
    ]);
    expect(linkedInFields(certificate)[0][0]).toBe("Issuing organisation");
  });

  it("puts every field in the Add to profile link", () => {
    const url = new URL(linkedInProfileUrl({ ...certificate, title: "Tally & GST", issuedAt: "2026-12-31T20:00:00Z" }));
    expect(Object.fromEntries(url.searchParams)).toEqual({ startTask: "CERTIFICATION_NAME", name: "Tally & GST", organizationName: "आदर्श Institute",
      issueYear: "2027", issueMonth: "1", certUrl: certificate.link, certId: "QRT-2027-AB12" });
  });

  it("keeps the whole link inside the share address", () => {
    expect(new URL(linkedInShareUrl(certificate.link)).searchParams.get("url")).toBe(certificate.link);
  });
});
