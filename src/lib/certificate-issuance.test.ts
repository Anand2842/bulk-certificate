import { describe, expect, it } from "vitest";
import { builtInIssuanceTemplate, certificateDesigns } from "./certificate-designs";
import { certificateGenerationConfig, mapCertificateRecipient, verificationFieldMapping } from "./certificate-issuance";

describe("verification fields for certificate designs", () => {
  it("keeps the selected column public when its header collides with a private template field", () => {
    const spreadsheetRow = { Name: "Avery", Public: "Share this", Private: "Internal note", note: "Public note" };
    const mapping = { note: "Private", course: "Public" };
    const selected = verificationFieldMapping(["note", "Public"], mapping);
    const recipient = mapCertificateRecipient(spreadsheetRow, "Name", "", mapping, selected);

    expect(selected.map(({ key }) => key)).toEqual(["note_public", "course"]);
    expect(recipient.recipientData).toEqual({ note: "Internal note", note_public: "Public note", course: "Share this" });
  });

  it("resolves the same selected spreadsheet column to each design's field", () => {
    const primary = verificationFieldMapping(["Program"], { course: "Program" });
    const alternative = verificationFieldMapping(["Program"], { qualification: "Program" });
    expect(primary).toEqual([{ header: "Program", key: "course" }]);
    expect(alternative).toEqual([{ header: "Program", key: "qualification" }]);
  });
});

it("keeps the mobile number only when its column is chosen", () => {
  const row = { Name: "Asha", Mobile: " 98765 43210 " };
  expect(mapCertificateRecipient(row, "Name", "", {}, [], "Mobile").recipientPhone).toBe("98765 43210");
  expect(mapCertificateRecipient(row, "Name", "", {}, []).recipientPhone).toBeUndefined();
});

it("tells recipients what the certificate says, not the name of its style", () => {
  const titles = certificateDesigns.slice(0, 7).map((design) =>
    certificateGenerationConfig(builtInIssuanceTemplate(design), design.fields, "Institute", null, new Date()).templateName);
  expect(new Set(titles)).toEqual(new Set(["Certificate of completion"]));
});
