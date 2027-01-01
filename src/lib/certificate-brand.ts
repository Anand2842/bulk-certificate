export interface IssuerProfile {
  brand_primary_color: string | null;
  brand_accent_color: string | null;
  verification_description: string | null;
  verification_cta_label: string | null;
  verification_cta_url: string | null;
  /** The language of the verification page and emails. Used once it is signed off. */
  language: string | null;
  /** The words suggested to recipients who share. Growth upwards. */
  share_caption: string | null;
}

export const issuerProfileColumns = "brand_primary_color, brand_accent_color, verification_description, verification_cta_label, verification_cta_url, language, share_caption";

export const issuerColorFields = [
  { key: "brand_primary_color", label: "Primary colour" },
  { key: "brand_accent_color", label: "Accent colour" },
] as const;

export const emptyIssuerProfile: IssuerProfile = {
  brand_primary_color: null,
  brand_accent_color: null,
  verification_description: null,
  verification_cta_label: null,
  verification_cta_url: null,
  language: null,
  share_caption: null,
};

/** The Q seal is part of these designs. Certificates without Qertiva branding use the copy without it. */
export function certificateArtwork<T extends string | null | undefined>(url: T, showQertiva?: boolean) {
  return showQertiva === false ? url?.replace(/^\/designs\/(signal|heritage|midnight|swiss|verdant|royal)\.png$/, "/designs/$1-plain.png") : url;
}

export function isBrandColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

export function verificationCtaUrl(value: string | null | undefined) {
  const input = value?.trim();
  if (!input || !/^https:\/\//i.test(input)) return null;
  try {
    const url = new URL(input);
    return url.username || url.password || !/^[a-z0-9.-]+$/i.test(url.hostname) || url.href.length > 2048
      ? null
      : url.href;
  } catch {
    return null;
  }
}

export function brandTextOn(background: string) {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(background.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return red * 0.2126 + green * 0.7152 + blue * 0.0722 > 0.179 ? "#000000" : "#ffffff";
}
