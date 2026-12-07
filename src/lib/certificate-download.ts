import { supabase } from "@/integrations/supabase/client";
export { certificateFileName } from "./certificate-file-name";

export const CERTIFICATE_PDF_BUCKET = "certificate-pdfs";
const PRIVATE_PDF_PREFIX = "storage:";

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
  const legacyBucket = "generated-certificates";
  const legacyMarker = "/storage/v1/object/public/" + legacyBucket + "/";
  const legacyPath = reference.split(legacyMarker)[1];
  if (legacyPath) {
    const { data, error } = await supabase.storage.from(legacyBucket).download(decodeURIComponent(legacyPath.split("?")[0]));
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
