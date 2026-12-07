import QRCode from "qrcode";
import type { Tables } from "@/integrations/supabase/types";
import { brandTextOn, isBrandColor } from "./certificate-brand";
import { sanitizeText } from "./certificate-layout";

export type CertificateShareIssuer = Pick<Tables<"organizations">,
  "name" | "logo_url" | "brand_primary_color" | "brand_accent_color">;

const qrOptions = { width: 512, margin: 4, errorCorrectionLevel: "M" as const, color: { dark: "#111827", light: "#ffffff" } };

export function certificateShareLink(origin: string, token: string) {
  return new URL(`/verify/${encodeURIComponent(token)}`, origin).href;
}

export function certificateShareText(issuer: string, link: string) {
  return `Check the current status of this certificate from ${sanitizeText(issuer) || "the issuer"}.\n${link}`;
}

export function certificateBadgeFileName(issuer: string) {
  const name = issuer.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, 48).replace(/-+$/g, "");
  return `verified-by-${name || "issuer"}.png`;
}

function pngFile(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not create the PNG file."));
    }, "image/png");
  });
}

export async function createCertificateShareQr(link: string) {
  const canvas = document.createElement("canvas");
  const [, svg] = await Promise.all([
    QRCode.toCanvas(canvas, link, qrOptions),
    QRCode.toString(link, { ...qrOptions, type: "svg" }),
  ]);
  return { canvas, png: await pngFile(canvas), svg: new Blob([svg], { type: "image/svg+xml" }) };
}

function loadBadgeLogo(source: string | null, signal: AbortSignal): Promise<HTMLImageElement | null> {
  if (!source || signal.aborted) return Promise.resolve(null);
  let url: URL;
  try {
    url = new URL(source, window.location.origin);
  } catch {
    return Promise.resolve(null);
  }
  if ((url.protocol !== "https:" && url.origin !== window.location.origin) || url.username || url.password) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.referrerPolicy = "no-referrer";
    const finish = (logo: HTMLImageElement | null) => {
      window.clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      image.onload = null;
      image.onerror = null;
      if (!logo) image.removeAttribute("src");
      resolve(logo);
    };
    const cancel = () => finish(null);
    const timeout = window.setTimeout(cancel, 4000);
    image.onload = () => finish(image.naturalWidth && image.naturalHeight ? image : null);
    image.onerror = cancel;
    signal.addEventListener("abort", cancel, { once: true });
    image.src = url.href;
  });
}

export async function createCertificateShareBadge(issuer: CertificateShareIssuer, qrCanvas: HTMLCanvasElement, signal: AbortSignal) {
  const name = sanitizeText(issuer.name) || "Issuer";
  const logo = await loadBadgeLogo(issuer.logo_url, signal);
  const primary = isBrandColor(issuer.brand_primary_color) ? issuer.brand_primary_color : "#5325a8";
  const accent = isBrandColor(issuer.brand_accent_color) ? issuer.brand_accent_color : "#e5d9fa";

  await document.fonts?.load('700 46px "DM Sans", "Noto Sans Devanagari"', name).catch(() => {});
  if (signal.aborted) throw new DOMException("Badge preparation was cancelled.", "AbortError");
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 288;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not draw the issuer badge.");

  context.fillStyle = primary;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = accent;
  context.fillRect(0, 0, canvas.width, 12);

  context.fillStyle = logo ? "#ffffff" : accent;
  context.fillRect(40, 85, 112, 112);
  if (logo) {
    const scale = Math.min(88 / logo.naturalWidth, 88 / logo.naturalHeight);
    const width = logo.naturalWidth * scale;
    const height = logo.naturalHeight * scale;
    context.drawImage(logo, 96 - width / 2, 141 - height / 2, width, height);
  } else {
    context.strokeStyle = brandTextOn(accent);
    context.lineWidth = 8;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.beginPath();
    context.moveTo(72, 141);
    context.lineTo(89, 158);
    context.lineTo(121, 125);
    context.stroke();
  }

  context.fillStyle = brandTextOn(primary);
  context.font = '600 27px "DM Sans", sans-serif';
  context.fillText("Verified by", 181, 113);
  context.font = '700 46px "DM Sans", "Noto Sans Devanagari", sans-serif';
  context.fillText(name, 181, 174, 506);
  context.font = '500 23px "DM Sans", sans-serif';
  context.fillText("Scan to check live status", 181, 218);
  context.imageSmoothingEnabled = false;
  context.drawImage(qrCanvas, 717, 41, 208, 208);

  return { png: await pngFile(canvas), logoMissing: Boolean(issuer.logo_url && !logo) };
}
