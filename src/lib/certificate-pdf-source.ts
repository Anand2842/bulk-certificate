import Papa from "papaparse";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { certificateFileName, getCertificatePdf, saveCertificateFile } from "./certificate-download";
import type { CertificateRenderer, GenerationConfig } from "./certificate-generator";
import { certificateShareLink, verifyOrigin } from "./verify-link";
import { createZip, MAX_ZIP_BYTES } from "./zip-file";

export type CertificateRecord = Pick<Tables<"certificates">,
  "batch_id" | "template_id" | "serial_number" | "recipient_name" | "recipient_data" | "verification_token" | "pdf_url">;
export const certificateRecordColumns =
  "batch_id, template_id, serial_number, recipient_name, recipient_data, verification_token, pdf_url" as const;

export const CERTIFICATES_PER_ZIP = 500;
// One PDF for a printer is built in memory, so a large one continues in a second PDF inside the same ZIP.
const MAX_PRINT_BYTES = 200 * 1024 * 1024;

type LoadDesign = (batchId: string, templateId: string) => Promise<GenerationConfig>;

async function savedDesign(batchId: string, templateId: string) {
  const { data, error } = await supabase.from("certificate_batch_designs").select("render_config")
    .eq("batch_id", batchId).eq("template_id", templateId).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("This certificate has no saved design.");
  return data.render_config as unknown as GenerationConfig;
}

async function loadRenderer(design: Promise<GenerationConfig>): Promise<CertificateRenderer> {
  const [{ prepareCertificateRenderer }, config] = await Promise.all([import("./certificate-generator"), design]);
  return prepareCertificateRenderer(config, verifyOrigin());
}

/** Draws PDFs on this device from the saved record. Older certificates still have a stored PDF, which is downloaded instead. */
export function certificatePdfSource(design: LoadDesign = savedDesign) {
  const renderers = new Map<string, Promise<CertificateRenderer>>();
  return async (certificate: CertificateRecord): Promise<Blob> => {
    if (certificate.pdf_url) return getCertificatePdf(certificate.pdf_url);
    if (!certificate.batch_id) throw new Error("This certificate has no saved design.");
    const key = `${certificate.batch_id}/${certificate.template_id}`;
    const renderer = renderers.get(key) ?? loadRenderer(design(certificate.batch_id, certificate.template_id));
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

export interface ZipOptions {
  /** One PDF each, one PNG each, or a single PDF with every certificate on its own page for a printer. */
  format?: "pdf" | "png" | "print";
  /** A column of the spreadsheet, such as Branch, to sort the files into folders by. */
  folder?: string;
  draw?: (certificate: CertificateRecord) => Promise<Blob>;
}

/** Up to 500 certificates, leaving out revoked and replaced ones. Parts count from zero. */
export const batchPart = async (batchId: string, part: number) =>
  (await batchCertificates(batchId, part * CERTIFICATES_PER_ZIP, CERTIFICATES_PER_ZIP)).filter(({ status }) => status !== "revoked" && status !== "reissued");

/** Save one ZIP of up to 500 certificates, leaving out revoked and replaced ones. Parts count from zero. */
export async function saveBatchZip(batchId: string, name: string, part: number, onProgress: Progress) {
  const certificates = await batchPart(batchId, part);
  if (!certificates.length) throw new Error("Every certificate here has been revoked or replaced.");
  return saveCertificatesZip(certificates, name, onProgress, part * CERTIFICATES_PER_ZIP + 1);
}

/** Letters, numbers and spaces only: the value comes from a spreadsheet and becomes a folder on someone's computer. */
const folderName = (value: unknown) => String(value ?? "").replace(/[^\p{L}\p{M}\p{N}_-]+/gu, " ").trim().slice(0, 60) || "Other";

async function pdfToPng(pdf: Blob) {
  const [{ drawPdf }, { pngFile }] = await Promise.all([import("./pdf-picture"), import("./certificate-share-kit")]);
  const [canvas] = await drawPdf(await pdf.arrayBuffer());
  const picture = await pngFile(canvas);
  canvas.width = canvas.height = 0; // Safari keeps the memory otherwise
  return picture;
}

/** Joins certificates into one PDF at their real size. */
async function printPack(format: ZipOptions["format"]) {
  if (format !== "print") return null;
  const { PDFDocument } = await import("pdf-lib");
  const pack = await PDFDocument.create();
  return {
    async add(pdf: Blob) {
      const source = await PDFDocument.load(await pdf.arrayBuffer());
      const first = pack.getPageCount() + 1;
      for (const page of await pack.copyPages(source, source.getPageIndices())) pack.addPage(page);
      return first;
    },
    finish: async () => new Blob([await pack.save()], { type: "application/pdf" }),
  };
}

/** Saves every certificate that can be made, with a list of them, and returns the ones that could not. */
export async function saveCertificatesZip(certificates: CertificateRecord[], name: string, onProgress: Progress, first = 1,
  { format = "pdf", folder, draw = certificatePdfSource() }: ZipOptions = {}) {
  const failed: CertificateRecord[] = [];
  let zip = createZip();
  let list: Record<string, string>[] = [];
  let print = await printPack(format);
  let printFile = 1;
  let printBytes = 0;
  const printName = () => printFile > 1 ? `print-${printFile}.pdf` : "print.pdf";
  let bytes = 0;
  let start = 0;
  for (const [index, certificate] of certificates.entries()) {
    try {
      const pdf = await draw(certificate);
      const place = folder && folderName((certificate.recipient_data as Record<string, unknown> | null)?.[folder]);
      let file = (place ? `${place}/` : "") + certificateFileName(certificate.recipient_name, certificate.serial_number);
      let saved = pdf;
      if (print) {
        file = `${printName()}, page ${await print.add(pdf)}`;
        printBytes += pdf.size;
      } else {
        if (format === "png") {
          saved = await pdfToPng(pdf);
          file = file.replace(/\.pdf$/, ".png");
        }
        await zip.add(file, saved);
      }
      list.push({ Name: certificate.recipient_name, "Certificate number": certificate.serial_number,
        "Verification link": certificateShareLink(verifyOrigin(), certificate.verification_token), File: file });
      bytes += saved.size;
    } catch (error) {
      failed.push(certificate);
      if (failed.length === certificates.length) throw error;
    }
    onProgress(index + 1, certificates.length);
    const last = index === certificates.length - 1;
    if (print && printBytes && (last || printBytes >= MAX_PRINT_BYTES)) {
      await zip.add(printName(), await print.finish());
      print = await printPack(format);
      printFile++;
      printBytes = 0;
    }
    if (bytes && (last || (bytes >= MAX_ZIP_BYTES && !printBytes))) {
      await zip.add("list.csv", new Blob(["\ufeff" + Papa.unparse(list, { escapeFormulae: true })], { type: "text/csv" }));
      saveCertificateFile(zip.finish(), `${name.replace(/\s+/g, "_")}_${first + start}-${first + index}.zip`);
      zip = createZip();
      list = [];
      printFile = 1;
      bytes = 0;
      start = index + 1;
    } else if (index % 5 === 4) {
      await new Promise((resolve) => window.setTimeout(resolve, 0)); // let the page repaint
    }
  }
  return { total: certificates.length, failed };
}
