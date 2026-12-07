import { PDFDocument, rgb, StandardFonts, type PDFImage } from "pdf-lib";
import { buildQrDataUrl } from "./certificate-html-renderer";
import {
  CERTIFICATE_FONT_FAMILY,
  computeCoverDimensions,
  computePdfBaselineY,
  computePdfTextX,
  computeFieldLayout,
  resolveFieldValue,
  sanitizeText,
} from "./certificate-layout";

export interface CertificateData {
  recipientName: string;
  recipientEmail?: string;
  recipientData: Record<string, string>;
  serialNumber: string;
  verificationToken: string;
}

export interface TemplateAssets {
  backgroundUrl?: string | null;
  logoUrl?: string | null;
  signatureUrl?: string | null;
  sealUrl?: string | null;
  logoX?: number; logoY?: number;
  signatureX?: number; signatureY?: number;
  sealX?: number; sealY?: number;
  logoWidth?: number; logoHeight?: number;
  signatureWidth?: number; signatureHeight?: number;
  sealWidth?: number; sealHeight?: number;
}

export interface DisplayToggles {
  showQrCode?: boolean;
  showCertificateId?: boolean;
  showOrgName?: boolean;
  qrCodeX?: number; qrCodeY?: number; qrSize?: number;
  certIdX?: number; certIdY?: number;
  orgNameX?: number; orgNameY?: number;
}

export interface GenerationConfig {
  templateName: string;
  organizationName: string;
  width: number;
  height: number;
  issueDate?: string;
  fields: {
    fieldKey: string;
    label: string;
    xPosition: number;
    yPosition: number;
    fontSize: number;
    fontColor: string;
    fontWeight: string;
    textAlign: "left" | "center" | "right";
    verticalAlign?: "top" | "middle" | "bottom" | "baseline";
    maxWidth?: number;
    fitMode?: string | null;
    minFontSize?: number | null;
    maxLines?: number | null;
  }[];
  assets?: TemplateAssets;
  displayToggles?: DisplayToggles;
}

export const generateSerialNumber = (prefix = "CERT"): string => {
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = globalThis.crypto?.randomUUID?.().replace(/-/g, "").slice(0, 16).toUpperCase()
    ?? Math.random().toString(36).substring(2, 14).padEnd(12, "0").toUpperCase();
  return `${prefix}-${timestamp}-${random}`;
};

// Helper to convert hex color to pdf-lib rgb
const hexToRgb = (hex: string) => {
  const cleanHex = hex.replace("#", "");
  const r = parseInt(cleanHex.substring(0, 2), 16) / 255;
  const g = parseInt(cleanHex.substring(2, 4), 16) / 255;
  const b = parseInt(cleanHex.substring(4, 6), 16) / 255;
  return rgb(r, g, b);
};

const fetchTemplateImage = async (pdf: PDFDocument, url: string) => {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15_000);
  let blob: Blob;
  try {
    const response = await fetch(url, { mode: "cors", signal: controller.signal });
    if (!response.ok) throw new Error(`Image request returned ${response.status}`);
    blob = await response.blob();
  } finally {
    window.clearTimeout(timeout);
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return pdf.embedPng(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return pdf.embedJpg(bytes);

  // The template editor accepts browser-supported images, including SVG and WebP.
  const source = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const scale = Math.min(1, 4096 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The browser could not convert the image");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await pdf.embedPng(canvas.toDataURL("image/png"));
  } finally {
    URL.revokeObjectURL(source);
  }
};

export type CertificateRenderer = (data: CertificateData) => Promise<Uint8Array>;

/** Load and embed the artwork once before any certificates are issued. */
export const prepareCertificateRenderer = async (
  config: GenerationConfig,
  verifyBaseUrl: string,
): Promise<CertificateRenderer> => {
  const assets = config.assets || {};
  if (!(assets.backgroundUrl || assets.logoUrl || assets.signatureUrl || assets.sealUrl)) {
    return (data) => renderCertificate(data, config, verifyBaseUrl);
  }

  const template = await PDFDocument.create();
  const page = template.addPage([config.width, config.height]);
  const requests = new Map<string, Promise<PDFImage>>();
  const load = (url: string | null | undefined, label: string) => {
    if (!url) return null;
    const existing = requests.get(url);
    if (existing) return existing;
    const request = fetchTemplateImage(template, url).catch((error) => {
      console.error(`Could not load certificate template ${label}`, error);
      throw new Error(`Could not load the template ${label}. Check your connection or replace the image.`);
    });
    requests.set(url, request);
    return request;
  };
  const [background, logo, signature, seal] = await Promise.all([
    load(assets.backgroundUrl, "background"),
    load(assets.logoUrl, "logo"),
    load(assets.signatureUrl, "signature"),
    load(assets.sealUrl, "seal"),
  ]);

  if (background) {
    const dimensions = computeCoverDimensions(background.width, background.height, config.width, config.height);
    page.drawImage(background, dimensions);
  }
  const drawOverlay = (image: PDFImage | null, xPct: number, yPct: number, width: number, height: number, defaultHeight: number) => {
    if (!image) return;
    const drawHeight = height > 0 ? height : defaultHeight;
    const drawWidth = width > 0 ? width : (image.width / image.height) * drawHeight;
    page.drawImage(image, {
      x: xPct / 100 * config.width - drawWidth / 2,
      y: config.height - yPct / 100 * config.height - drawHeight / 2,
      width: drawWidth,
      height: drawHeight,
    });
  };
  drawOverlay(logo, assets.logoX ?? 50, assets.logoY ?? 5, assets.logoWidth ?? 0, assets.logoHeight ?? 0, 50);
  drawOverlay(signature, assets.signatureX ?? 25, assets.signatureY ?? 85, assets.signatureWidth ?? 0, assets.signatureHeight ?? 0, 40);
  drawOverlay(seal, assets.sealX ?? 80, assets.sealY ?? 82, assets.sealWidth ?? 0, assets.sealHeight ?? 0, 60);
  await template.flush();
  return (data) => renderCertificate(data, config, verifyBaseUrl, template);
};

/**
 * Generate a certificate PDF. Text supported by Helvetica stays selectable.
 * The browser shapes other scripts for transparent text layers.
 */
const renderCertificate = async (
  data: CertificateData,
  config: GenerationConfig,
  verifyBaseUrl: string,
  template?: PDFDocument,
): Promise<Uint8Array> => {
  const pdfDoc = await PDFDocument.create();
  const page = template
    ? pdfDoc.addPage((await pdfDoc.copyPages(template, [0]))[0])
    : pdfDoc.addPage([config.width, config.height]);
  
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const helveticaBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const vectorCharacters = new Set(helvetica.getCharacterSet());

  const prepareText = async (sample: string, size: number, bold = false) => {
    const font = bold ? helveticaBold : helvetica;
    if (Array.from(sample).every((character) => vectorCharacters.has(character.codePointAt(0)!))) {
      return {
        measure: (text: string) => font.widthOfTextAtSize(text, size),
        draw: (text: string, x: number, y: number, color: string) => {
          page.drawText(text, { x, y, size, font, color: hexToRgb(color) });
        },
      };
    }

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The browser could not render certificate text.");
    const canvasFont = `${bold ? "bold" : "normal"} ${size}px ${CERTIFICATE_FONT_FAMILY}`;
    await document.fonts.load(canvasFont, sample);
    context.font = canvasFont;
    context.textAlign = "left";
    context.textBaseline = "alphabetic";

    return {
      measure: (text: string) => context.measureText(text).width,
      draw: async (text: string, x: number, y: number, color: string) => {
        const bounds = context.measureText(text);
        // Pad the actual glyph bounds to preserve accents and antialiased edges.
        const left = Math.max(0, Math.floor(x - bounds.actualBoundingBoxLeft) - 1);
        const right = Math.min(config.width, Math.ceil(x + bounds.actualBoundingBoxRight) + 1);
        const bottom = Math.max(0, Math.floor(y - bounds.actualBoundingBoxDescent) - 1);
        const top = Math.min(config.height, Math.ceil(y + bounds.actualBoundingBoxAscent) + 1);
        if (right <= left || top <= bottom) return;

        const scale = 3;
        canvas.width = Math.ceil((right - left) * scale);
        canvas.height = Math.ceil((top - bottom) * scale);
        context.scale(scale, scale);
        context.font = canvasFont;
        context.textAlign = "left";
        context.textBaseline = "alphabetic";
        context.fillStyle = color;
        context.fillText(text, x - left, top - y);

        const image = await pdfDoc.embedPng(canvas.toDataURL("image/png"));
        page.drawImage(image, { x: left, y: bottom, width: canvas.width / scale, height: canvas.height / scale });
      },
    };
  };

  const t = config.displayToggles || {};

  // Draw the recipient-specific QR code.
  if (t.showQrCode !== false) {
    const qrUrl = await buildQrDataUrl(`${verifyBaseUrl}/verify/${data.verificationToken}`);
    const qrBytes = Uint8Array.from(atob(qrUrl.split(",")[1]), (c) => c.charCodeAt(0));
    const qrImg = await pdfDoc.embedPng(qrBytes);
    
    const qrSize = Math.max(24, Math.min(240, t.qrSize ?? 80));
    const qx = ((t.qrCodeX ?? 90) / 100) * config.width - qrSize / 2;
    // Remember PDF is bottom-up
    const qy = config.height - (((t.qrCodeY ?? 90) / 100) * config.height) - qrSize / 2;
    page.drawImage(qrImg, { x: qx, y: qy, width: qrSize, height: qrSize });
    
    // "Scan to verify" text
    const capFont = helvetica;
    const capSize = 7;
    const capText = "Scan to verify";
    const capW = capFont.widthOfTextAtSize(capText, capSize);
    page.drawText(capText, {
      x: qx + qrSize / 2 - capW / 2,
      y: qy - capSize - 2, // slightly below QR
      size: capSize,
      font: capFont,
      color: hexToRgb("#808080"),
    });
  }

  // 4. Draw Certificate ID
  if (t.showCertificateId !== false) {
    const certText = `Certificate ID: ${sanitizeText(data.serialNumber || "CERT-XXXXXX")}`;
    const cidSize = 9;
    const text = await prepareText(certText, cidSize);
    const cx = computePdfTextX(config.width, t.certIdX ?? 50, text.measure(certText), "center");
    const cy = config.height - (((t.certIdY ?? 90) / 100) * config.height);
    await text.draw(certText, cx, cy, "#808080");
  }

  // 5. Draw Org Name
  if (t.showOrgName !== false) {
    const orgText = sanitizeText(config.organizationName || "Org Name");
    const orgSize = 10;
    const text = await prepareText(orgText, orgSize, true);
    const ox = computePdfTextX(config.width, t.orgNameX ?? 10, text.measure(orgText), "center");
    const oy = config.height - (((t.orgNameY ?? 90) / 100) * config.height);
    await text.draw(orgText, ox, oy, "#141E32");
  }

  // 6. Draw Dynamic Text Fields
  for (const f of config.fields) {
    const val = resolveFieldValue({ fieldKey: f.fieldKey, label: f.label }, { recipientName: data.recipientName, recipientData: data.recipientData });
    if (!val) continue;

    const bold = f.fontWeight === "bold";
    const baseText = await prepareText(val, f.fontSize, bold);
    const layout = computeFieldLayout({
      text: val,
      fontSize: f.fontSize,
      maxWidth: f.maxWidth,
      minFontSize: f.minFontSize,
      maxLines: f.maxLines,
      fitMode: f.fitMode,
      measure: (text) => baseText.measure(text),
    });
    const text = layout.fontSize === f.fontSize ? baseText : await prepareText(val, layout.fontSize, bold);

    for (let i = 0; i < layout.lines.length; i++) {
      const line = layout.lines[i];
      const lineW = text.measure(line);
      const px = computePdfTextX(config.width, f.xPosition, lineW, f.textAlign);
      const py = computePdfBaselineY(config.height, f.yPosition, layout.fontSize, layout.lines.length, i, f.verticalAlign);
      await text.draw(line, px, py, f.fontColor || "#000000");
    }
  }

  return pdfDoc.save();
};
