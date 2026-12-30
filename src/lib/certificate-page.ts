// Canvas units correspond to PDF points. Preserve the units of saved layouts.
export const certificatePagePresets = [
  { id: "a4", label: "A4", width: 595, height: 842 },
  { id: "a5", label: "A5", width: 420, height: 595 },
  { id: "letter", label: "US Letter", width: 612, height: 792 },
] as const;

export const defaultCertificatePage = { width: 842, height: 595 };
export const minCertificatePageSide = 1;
export const maxCertificatePageSide = 14400;

export function isCertificatePageSide(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value)
    && value >= minCertificatePageSide && value <= maxCertificatePageSide;
}

export function certificatePage(width: unknown, height: unknown) {
  return isCertificatePageSide(width) && isCertificatePageSide(height)
    ? { width, height }
    : defaultCertificatePage;
}

export function certificatePagePreset(width: number, height: number) {
  return certificatePagePresets.find((preset) =>
    preset.width === Math.min(width, height) && preset.height === Math.max(width, height)
  );
}

export function certificateFieldWidth(maxWidth: number | null | undefined, pageWidth: number) {
  return maxWidth ? Math.min(maxWidth, pageWidth) : undefined;
}

/** Pictures a design may use. The storage bucket refuses anything else. */
export const artworkTypes = "image/png,image/jpeg,image/webp";
export const maxArtworkBytes = 10 * 1024 * 1024;
