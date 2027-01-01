/**
 * The one public sample. The person, the institute and the course are made up, and the certificate says so.
 * Its QR code and its typed code open the record in supabase/sample-certificate.sql. Change both together, then run scripts/render-sample-pdf.mjs.
 */
export const sampleCertificate = {
  design: "signal",
  recipientName: "Asha Example",
  issuer: "Qertiva Sample Institute",
  recipientData: { course: "Sample Course in Data Analytics", date: "1 January 2027" },
  code: "QRT-2027-SAMPLE",
  token: "5a3e1c9b7d2f4086b1e4a9c05d7f3268",
} as const;

export const samplePath = `/verify/${sampleCertificate.token}`;
