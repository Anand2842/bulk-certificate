// @vitest-environment node
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { expect, it } from "vitest";
import { sampleCertificate, samplePath } from "./sample-certificate";

it("has the same details in the record as on the certificate", () => {
  const sql = readFileSync("supabase/sample-certificate.sql", "utf8");
  const { recipientName, issuer, recipientData, code, token } = sampleCertificate;
  for (const value of [recipientName, issuer, recipientData.course, recipientData.date, code, token]) expect(sql).toContain(value);
  expect(new Date("2027-01-01T12:00:00+05:30").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })).toBe(recipientData.date);
  expect(samplePath).toBe(`/verify/${token}`);
});

it("prints on A4 with 3 mm to trim on every side", async () => {
  const pdf = await PDFDocument.load(readFileSync("public/samples/qertiva-sample-certificate.pdf"));
  const mm = (points: number) => Math.round(points / 72 * 25.4 * 10) / 10;
  const [page] = pdf.getPages();
  const { x, y, width, height } = page.getTrimBox();
  expect([x, y, width, height].map(mm)).toEqual([3, 3, 297, 210]);
  expect([page.getBleedBox().width, page.getBleedBox().height].map(mm)).toEqual([303, 216]);
  expect(pdf.getTitle()).toContain(sampleCertificate.code);
});
