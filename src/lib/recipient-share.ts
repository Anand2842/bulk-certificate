import QRCode from "qrcode";
import { linkedInShareUrl } from "@/components/LinkedInShare";
import { brandTextOn, isBrandColor } from "./certificate-brand";
import { sanitizeText } from "./certificate-layout";
import { pngFile } from "./certificate-share-kit";
import { indicFamilies, loadCertificateTextFonts } from "./certificate-text";
import { shareText } from "./share-captions";
import { fillText, shownLanguage } from "../../supabase/functions/_shared/languages.ts";

export type SharePlatform = "linkedin_post" | "linkedin_profile" | "whatsapp" | "instagram_story" | "instagram_post" | "facebook" | "x" | "telegram" | "other";

/** Facebook and LinkedIn ignore text sent this way, so the caption is copied for pasting instead. */
export const shareTargets: { platform: SharePlatform; label: string; copies?: boolean; href: (caption: string, link: string) => string }[] = [
  { platform: "linkedin_post", label: "LinkedIn", copies: true, href: (_, link) => linkedInShareUrl(link) },
  { platform: "whatsapp", label: "WhatsApp", href: (caption, link) => `https://wa.me/?text=${encodeURIComponent(`${caption}\n${link}`.trim())}` },
  { platform: "facebook", label: "Facebook", copies: true, href: (_, link) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}` },
  { platform: "x", label: "X", href: (caption, link) => `https://x.com/intent/post?text=${encodeURIComponent(caption)}&url=${encodeURIComponent(link)}` },
  { platform: "telegram", label: "Telegram", href: (caption, link) => `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(caption)}` },
];

export const pictureSizes = { story: { width: 1080, height: 1920 }, post: { width: 1080, height: 1080 } } as const;

/** Breaks text into lines that fit, ending with … when there are more than allowed. */
export function wrapText(text: string, fits: (line: string) => boolean, most: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const longer = line ? `${line} ${word}` : word;
    if (!line || fits(longer)) line = longer;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  if (lines.length > most) lines.splice(most - 1, lines.length, `${lines[most - 1]}…`);
  return lines.map((value) => {
    if (fits(value)) return value;
    const letters = Array.from(value.replace(/…$/, ""));
    while (letters.length && !fits(`${letters.join("")}…`)) letters.pop();
    return `${letters.join("")}…`;
  });
}

/** A picture of the certificate with its title, issuer and a QR code large enough to scan from a phone. */
export async function createSharePicture(shape: keyof typeof pictureSizes, certificate: HTMLCanvasElement, details: {
  title: string; issuer: string; link: string; color?: string | null; showQertiva: boolean; language?: string | null;
}) {
  const { width, height } = pictureSizes[shape];
  const title = sanitizeText(details.title);
  const issuer = sanitizeText(details.issuer);
  const words = shareText(shownLanguage(details.language));
  const from = fillText(words.from, { issuer });
  const scan = `${words.scan}${details.showQertiva ? " · Qertiva" : ""}`;
  const qr = document.createElement("canvas");
  await Promise.all([
    QRCode.toCanvas(qr, details.link, { width: 220, margin: 2, errorCorrectionLevel: "M", color: { dark: "#121216", light: "#ffffff" } }),
    loadCertificateTextFonts(title + from + scan),
    document.fonts?.load(`700 52px "DM Sans"`, title).catch(() => {}),
  ]);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not draw the picture.");
  const background = isBrandColor(details.color) ? details.color : "#121216";
  const margin = 60;
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);

  // Instagram covers the top and bottom of a story with its own buttons, so nothing goes in the outer 250.
  const space = shape === "story" ? { top: 250, bottom: height - 250 - 220 } : { top: margin, bottom: height - margin - 220 };
  const scale = Math.min((width - margin * 2) / certificate.width, (space.bottom - space.top - 40) / certificate.height);
  const drawn = { width: certificate.width * scale, height: certificate.height * scale };
  context.imageSmoothingQuality = "high";
  context.drawImage(certificate, (width - drawn.width) / 2, space.top + (space.bottom - 40 - space.top - drawn.height) / 2, drawn.width, drawn.height);

  context.drawImage(qr, width - margin - 220, space.bottom);
  context.fillStyle = brandTextOn(background);
  const write = (text: string, font: string, lines: number, size: number, y: number) => {
    context.font = `${font} ${size}px "DM Sans", ${indicFamilies}, sans-serif`;
    const wrapped = wrapText(text, (line) => context.measureText(line).width <= width - margin * 3 - 220, lines);
    wrapped.forEach((line, index) => context.fillText(line, margin, y + size + index * size * 1.25));
    return y + wrapped.length * size * 1.25;
  };
  const below = write(title, "700", 2, 44, space.bottom - 4);
  write(from, "500", 1, 32, below + 6);
  write(scan, "500", 1, 26, space.bottom + 180);
  return pngFile(canvas);
}
