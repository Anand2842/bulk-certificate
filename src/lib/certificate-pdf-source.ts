import JSZip from "jszip";
import Papa from "papaparse";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { certificateFileName, getCertificatePdf, saveCertificateFile } from "./certificate-download";
import type { CertificateRenderer, GenerationConfig } from "./certificate-generator";
import { certificateShareLink, verifyOrigin } from "./verify-link";

export type CertificateRecord = Pick<Tables<"certificates">,
  "batch_id" | "template_id" | "serial_number" | "recipient_name" | "recipient_data" | "verification_token" | "pdf_url">;
export const certificateRecordColumns =
  "batch_id, template_id, serial_number, recipient_name, recipient_data, verification_token, pdf_url" as const;

export const CERTIFICATES_PER_ZIP = 500;
// Large uploaded artwork is copied into every PDF. Save early instead of filling the device's memory.
const MAX_ZIP_BYTES = 200 * 1024 * 1024;

async function loadRenderer(batchId: string, templateId: string): Promise<CertificateRenderer> {
  const [{ prepareCertificateRenderer }, { data, error }] = await Promise.all([
    import("./certificate-generator"),
    supabase.from("certificate_batch_designs").select("render_config")
      .eq("batch_id", batchId).eq("template_id", templateId).maybeSingle(),
  ]);
  if (error) throw error;
  if (!data) throw new Error("This certificate has no saved design.");
  return prepareCertificateRenderer(data.render_config as unknown as GenerationConfig, verifyOrigin());
}

/** Draws PDFs on this device from the saved record. Older certificates still have a stored PDF, which is downloaded instead. */
export function certificatePdfSource() {
  const renderers = new Map<string, Promise<CertificateRenderer>>();
  return async (certificate: CertificateRecord): Promise<Blob> => {
    if (certificate.pdf_url) return getCertificatePdf(certificate.pdf_url);
    if (!certificate.batch_id) throw new Error("This certificate has no saved design.");
    const key = `${certificate.batch_id}/${certificate.template_id}`;
    const renderer = renderers.get(key) ?? loadRenderer(certificate.batch_id, certificate.template_id);
    renderers.set(key, renderer);
    const bytes = await (await renderer)({
      recipientName: certificate.recipient_name,
      recipientData: certificate.recipient_data as Record<string, string>,
      serialNumber: certificate.serial_number,
      verificationToken: certificate.verification_token,
    });
    return new Blob([bytes], { type: "application/pdf" });
  };
}

export async function saveCertificatePdf(certificate: CertificateRecord) {
  const pdf = await certificatePdfSource()(certificate);
  saveCertificateFile(pdf, certificateFileName(certificate.recipient_name, certificate.serial_number));
}

/** Issued certificates in spreadsheet order. */
export async function batchCertificates(batchId: string, offset: number, count: number) {
  const { data, error } = await supabase.from("certificates").select(`${certificateRecordColumns}, status`)
    .eq("batch_id", batchId).neq("status", "draft")
    .order("created_at").order("id").range(offset, offset + count - 1);
  if (error) throw error;
  return data;
}

type Progress = (done: number, total: number) => void;

/** Save one ZIP of up to 500 certificates, leaving out revoked and replaced ones. Parts count from zero. */
export async function saveBatchZip(batchId: string, name: string, part: number, onProgress: Progress) {
  const certificates = (await batchCertificates(batchId, part * CERTIFICATES_PER_ZIP, CERTIFICATES_PER_ZIP))
    .filter(({ status }) => status !== "revoked" && status !== "reissued");
  if (!certificates.length) throw new Error("Every certificate here has been revoked or replaced.");
  return saveCertificatesZip(certificates, name, onProgress, part * CERTIFICATES_PER_ZIP + 1);
}

/** Saves every certificate that can be made, with a list of them, and returns the ones that could not. */
export async function saveCertificatesZip(certificates: CertificateRecord[], name: string, onProgress: Progress, first = 1) {
  const draw = certificatePdfSource();
  const failed: CertificateRecord[] = [];
  let zip = new JSZip();
  let list: Record<string, string>[] = [];
  let bytes = 0;
  let start = 0;
  for (const [index, certificate] of certificates.entries()) {
    try {
      const pdf = await draw(certificate);
      const file = certificateFileName(certificate.recipient_name, certificate.serial_number);
      zip.file(file, pdf);
      list.push({ Name: certificate.recipient_name, "Certificate number": certificate.serial_number,
        "Verification link": certificateShareLink(verifyOrigin(), certificate.verification_token), File: file });
      bytes += pdf.size;
    } catch (error) {
      failed.push(certificate);
      if (failed.length === certificates.length) throw error;
    }
    onProgress(index + 1, certificates.length);
    if (bytes && (bytes >= MAX_ZIP_BYTES || index === certificates.length - 1)) {
      zip.file("list.csv", "\ufeff" + Papa.unparse(list, { escapeFormulae: true }));
      saveCertificateFile(await zip.generateAsync({ type: "blob" }),
        `${name.replace(/\s+/g, "_")}_${first + start}-${first + index}.zip`);
      zip = new JSZip();
      list = [];
      bytes = 0;
      start = index + 1;
    } else if (index % 5 === 4) {
      await new Promise((resolve) => window.setTimeout(resolve, 0)); // let the page repaint
    }
  }
  return { total: certificates.length, failed };
}
