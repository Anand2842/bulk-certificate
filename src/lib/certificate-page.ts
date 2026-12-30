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
/** A background may also be a one-page PDF, which is turned into a picture before it is stored. */
export const backgroundTypes = `${artworkTypes},application/pdf`;
export const maxArtworkBytes = 10 * 1024 * 1024;

/** What an uploaded background will lose on this page. It fills the page without being stretched, so another shape is cropped. */
export function backgroundPictureNote(picture: { width: number; height: number }, page: { width: number; height: number }) {
  const difference = picture.width / picture.height / (page.width / page.height);
  const sharp = [page.width, page.height].map((side) => Math.round(side / 72 * 150));
  return [
    (difference > 1.03 || difference < 0.97) && `This picture is not the same shape as the page, so its ${difference > 1 ? "left and right" : "top and bottom"} edges will be cut off.`,
    (picture.width < sharp[0] || picture.height < sharp[1]) && `It is ${picture.width} × ${picture.height} pixels and may look blurred in print. Use at least ${sharp[0]} × ${sharp[1]}.`,
  ].filter(Boolean).join(" ");
}
