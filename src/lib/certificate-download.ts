import { supabase } from "@/integrations/supabase/client";

export const CERTIFICATE_PDF_BUCKET = "certificate-pdfs";
const PRIVATE_PDF_PREFIX = "storage:";

export function certificateFileName(recipientName: string, serialNumber: string) {
  const safeName = recipientName.replace(/[<>:"/\\|?*\p{Cc}\s]+/gu, "_").replace(/^[._]+|[._]+$/g, "");
  const holder = Array.from(safeName).slice(0, 48).join("") || "certificate";
  const serial = serialNumber.replace(/[^a-z0-9-]/gi, "") || "document";
  return `${holder}_${serial}.pdf`;
}

export function privateCertificatePdf(path: string) {
  return `${PRIVATE_PDF_PREFIX}${path}`;
}

export async function getCertificatePdf(reference: string): Promise<Blob> {
  if (reference.startsWith(PRIVATE_PDF_PREFIX)) {
    const { data, error } = await supabase.storage.from(CERTIFICATE_PDF_BUCKET)
      .download(reference.slice(PRIVATE_PDF_PREFIX.length));
    if (error) throw error;
    return data;
  }

  const response = await fetch(reference);
  if (!response.ok) throw new Error("Could not download this certificate.");
  return response.blob();
}

export function saveCertificateFile(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
