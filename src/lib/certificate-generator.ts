import { PDFDocument, rgb, StandardFonts, type PDFImage } from "pdf-lib";
import { buildQrDataUrl } from "./certificate-html-renderer";
import { certificateFieldWidth, isCertificatePageSide } from "./certificate-page";
import { certificateArtwork, isBrandColor } from "./certificate-brand";
import {
  computeCoverDimensions,
  computePdfBaselineY,
  computePdfTextX,
  resolveFieldValue,
  sanitizeText,
  type HorizontalTextAlign,
  type VerticalTextAlign,
} from "./certificate-layout";
import {
  certificateCanvasFont, certificateTextDefaults, layoutCertificateText, loadCertificateTextFonts,
  type CertificateTextSettings,
} from "./certificate-text";
import { pageHeadings, type ExtraPage } from "./extra-pages";
import { drawPageContent, drawPageFrame, extraPageSize, pageWriter, type ShapedText } from "./extra-pages-pdf";
import { longDate } from "./verdict";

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
  organizationColor?: string | null;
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
  /** The database sets this from the issuer's plan. Certificates issued before plans leave it out. */
  showQertiva?: boolean;
  /** A marksheet, letter or other page after the certificate. */
  pages?: ExtraPage[];
}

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
  if (!isCertificatePageSide(config.width) || !isCertificatePageSide(config.height)) {
    throw new Error("Invalid certificate page dimensions.");
  }
  await loadCertificateTextFonts();
  const assets = config.assets || {};
  const pages = config.pages ?? [];
  if (!(assets.backgroundUrl || assets.logoUrl || assets.signatureUrl || assets.sealUrl || pages.length)) {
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
    load(certificateArtwork(assets.backgroundUrl, config.showQertiva), "background"),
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
  const shaped: ShapedText = new Map();
  if (pages.length) {
    await loadCertificateTextFonts(JSON.stringify([config.organizationName, pages, pages.map(({ language }) => language && pageHeadings[language])]));
    const writer = pageWriter(template, { regular: await template.embedFont(StandardFonts.Helvetica), bold: await template.embedFont(StandardFonts.HelveticaBold) }, shaped);
    for (const extra of pages) {
      await drawPageFrame(template.addPage([extraPageSize.width, extraPageSize.height]), extra, writer,
        { issuer: sanitizeText(config.organizationName), color: pageColor(config), logo, signature, seal });
    }
  }
  await template.flush();
  return (data) => renderCertificate(data, config, verifyBaseUrl, template, shaped);
};

const pageColor = (config: GenerationConfig) => isBrandColor(config.organizationColor) ? config.organizationColor : "#141E32";

/**
 * Generate a certificate PDF. Text supported by Helvetica stays selectable.
 * The browser shapes other scripts for transparent text layers.
 */
const renderCertificate = async (
  data: CertificateData,
  config: GenerationConfig,
  verifyBaseUrl: string,
  template?: PDFDocument,
  shaped: ShapedText = new Map(),
): Promise<Uint8Array> => {
  await loadCertificateTextFonts(JSON.stringify([data.recipientName, data.recipientData, config.organizationName, config.fields.map(({ label }) => label)]));
  const pdfDoc = await PDFDocument.create();
  const [page, ...extraPages] = template
    ? (await pdfDoc.copyPages(template, template.getPageIndices())).map((copy) => pdfDoc.addPage(copy))
    : [pdfDoc.addPage([config.width, config.height])];
  
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const helveticaBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  let rasterCanvas: HTMLCanvasElement | undefined;
  const drawShapedText = async (text: string, x: number, y: number, color: string, canvasFont: string) => {
    const canvas = rasterCanvas ??= document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The browser could not render certificate text.");
    context.resetTransform();
    context.font = canvasFont;
    context.textAlign = "left";
    context.textBaseline = "alphabetic";

    const bounds = context.measureText(text);
    // Pad the glyph bounds to preserve accents and antialiased edges.
    const left = Math.max(0, Math.floor(x - bounds.actualBoundingBoxLeft) - 1);
    const right = Math.min(config.width, Math.ceil(x + bounds.actualBoundingBoxRight) + 1);
    const bottom = Math.max(0, Math.floor(y - bounds.actualBoundingBoxDescent) - 1);
    const top = Math.min(config.height, Math.ceil(y + bounds.actualBoundingBoxAscent) + 1);
    if (right <= left || top <= bottom) return;

    const scale = 3;
    canvas.width = (right - left) * scale;
    canvas.height = (top - bottom) * scale;
    context.scale(scale, scale);
    context.font = canvasFont;
    context.textAlign = "left";
    context.textBaseline = "alphabetic";
    context.fillStyle = color;
    context.fillText(text, x - left, top - y);

    const image = await pdfDoc.embedPng(canvas.toDataURL("image/png"));
    page.drawImage(image, { x: left, y: bottom, width: canvas.width / scale, height: canvas.height / scale });
  };

  const drawText = async (value: string, settings: CertificateTextSettings, color: string,
    xPosition: number, yPosition: number, align: HorizontalTextAlign = "center", vertical: VerticalTextAlign = "middle") => {
    const layout = layoutCertificateText(value, settings);
    const font = layout.bold ? helveticaBold : helvetica;
    for (const [index, line] of layout.lines.entries()) {
      const x = computePdfTextX(config.width, xPosition, line.width, align);
      const y = computePdfBaselineY(config.height, yPosition, layout.fontSize, layout.lines.length, index, vertical);
      if (layout.vector) {
        page.drawText(line.text, { x, y, size: layout.fontSize, font, color: hexToRgb(color) });
      } else {
        await drawShapedText(line.text, x, y, color, certificateCanvasFont(layout.fontSize, layout.bold));
      }
    }
  };

  const t = config.displayToggles || {};

  // Draw the recipient-specific QR code.
  let qrImg: PDFImage | undefined;
  if (t.showQrCode !== false || extraPages.length) {
    const qrUrl = await buildQrDataUrl(`${verifyBaseUrl}/verify/${data.verificationToken}`);
    const qrBytes = Uint8Array.from(atob(qrUrl.split(",")[1]), (c) => c.charCodeAt(0));
    qrImg = await pdfDoc.embedPng(qrBytes);
  }
  if (t.showQrCode !== false && qrImg) {
    const qrSize = Math.max(24, Math.min(240, t.qrSize ?? 80));
    const qx = ((t.qrCodeX ?? 90) / 100) * config.width - qrSize / 2;
    // Remember PDF is bottom-up
    const qy = config.height - (((t.qrCodeY ?? 90) / 100) * config.height) - qrSize / 2;
    page.drawImage(qrImg, { x: qx, y: qy, width: qrSize, height: qrSize });
    
    const caption = config.showQertiva ? certificateTextDefaults.brandedQrCaption : certificateTextDefaults.qrCaption;
    await drawText(caption.text, caption, "#808080", t.qrCodeX ?? 90,
      (config.height - qy + caption.gap) * 100 / config.height, "center", "top");
  }

  // 4. Draw Certificate ID
  if (t.showCertificateId !== false) {
    const certText = `Certificate ID: ${sanitizeText(data.serialNumber || "QRT-0000-0000")}`;
    await drawText(certText, certificateTextDefaults.certificateId, "#808080", t.certIdX ?? 50, t.certIdY ?? 90);
  }

  // 5. Draw Org Name
  if (t.showOrgName !== false) {
    const orgText = sanitizeText(config.organizationName || "Org Name");
    await drawText(orgText, certificateTextDefaults.issuer, isBrandColor(config.organizationColor) ? config.organizationColor : "#141E32",
      t.orgNameX ?? 10, t.orgNameY ?? 90);
  }

  // 6. Draw Dynamic Text Fields
  for (const f of config.fields) {
    const val = resolveFieldValue({ fieldKey: f.fieldKey, label: f.label }, { recipientName: data.recipientName, recipientData: data.recipientData });
    if (!val) continue;

    await drawText(val, {
      ...f,
      maxWidth: certificateFieldWidth(f.maxWidth, config.width),
    }, f.fontColor || "#000000", f.xPosition, f.yPosition, f.textAlign, f.verticalAlign);
  }

  // 7. The pages behind the certificate. The same QR code verifies all of them.
  if (extraPages.length && qrImg) {
    const writer = pageWriter(pdfDoc, { regular: helvetica, bold: helveticaBold }, shaped);
    const issuer = sanitizeText(config.organizationName);
    const caption = config.showQertiva ? certificateTextDefaults.brandedQrCaption : certificateTextDefaults.qrCaption;
    for (const [index, extra] of (config.pages ?? []).entries()) {
      await drawPageContent(extraPages[index], extra, writer, {
        name: sanitizeText(data.recipientName), code: sanitizeText(data.serialNumber), issuer, data: data.recipientData,
        issuedOn: longDate(config.issueDate ?? new Date().toISOString()),
      }, pageColor(config));
      extraPages[index].drawImage(qrImg, { x: 477, y: 72, width: 70, height: 70 });
      await writer.text(extraPages[index], caption.text, 452, 772, 120, { size: caption.fontSize, color: "#808080", align: "center" });
      await writer.text(extraPages[index], `Page ${index + 2} of ${extraPages.length + 1}`, 48, 800, 499, { size: 8, color: "#808080", align: "center" });
    }
  }

  return pdfDoc.save();
};
