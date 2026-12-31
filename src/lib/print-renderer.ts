import { PDFDocument, degrees, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import QRCode from "qrcode";
import Papa from "papaparse";
import { certificateFileName } from "./certificate-file-name";
import { PRINT_SERVER_BATCH_LIMIT } from "./print-limits";
import type { Paper, PrintDetails, PrintRecipient } from "./print-types";
import { indicFamilies } from "./certificate-text";
import { createZip, MAX_ZIP_BYTES } from "./zip-file";

const point = (mm: number) => mm * 72 / 25.4;
const PAPER: Record<Paper, readonly [number, number]> = { a4: [297, 210], letter: [279.4, 215.9] };
const BLEED = 3;
const MARK_MARGIN = 8;
const QR_MM = 23;
const BLACK = rgb(0, 0, 0);

export const PRINT_ARTWORK_LIMIT = 20 * 1024 * 1024;

export function printGeometry(paper: Paper) {
  const [width, height] = PAPER[paper];
  return {
    left: point(MARK_MARGIN), bottom: point(MARK_MARGIN), width: point(width), height: point(height),
    pageWidth: point(width + 2 * MARK_MARGIN), pageHeight: point(height + 2 * MARK_MARGIN), bleed: point(BLEED),
  };
}

async function inspectArtwork(file: Blob) {
  if (file.size > PRINT_ARTWORK_LIMIT) throw new Error("Choose artwork under 20 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) {
    const pdf = await PDFDocument.create();
    const image = await pdf.embedPng(bytes);
    return { format: "png" as const, bytes, width: image.width, height: image.height, trim: null };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    const pdf = await PDFDocument.create();
    const image = await pdf.embedJpg(bytes);
    return { format: "jpg" as const, bytes, width: image.width, height: image.height, trim: null };
  }
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
    throw new Error("Choose a single-page PDF, PNG or JPEG.");
  }
  const pdf = await PDFDocument.load(bytes);
  if (pdf.getPageCount() !== 1 || pdf.getPage(0).getRotation().angle % 360 !== 0) {
    throw new Error("Export one landscape PDF page with rotation applied.");
  }
  const page = pdf.getPage(0);
  const crop = page.getCropBox();
  const trim = page.getTrimBox();
  return { format: "pdf" as const, page, crop, width: crop.width, height: crop.height, trim };
}

function artworkPlacement(art: Awaited<ReturnType<typeof inspectArtwork>>, paper: Paper) {
  const g = printGeometry(paper);
  const bleedWidth = g.width + 2 * g.bleed;
  const bleedHeight = g.height + 2 * g.bleed;
  const imageRatio = art.width / art.height;
  const trimRatio = g.width / g.height;
  const bleedRatio = bleedWidth / bleedHeight;
  if (art.format === "pdf") {
    const { trim, crop } = art;
    const trimWidth = trim.width;
    const trimHeight = trim.height;
    const hasSeparateTrim = trimWidth < crop.width && trimHeight < crop.height;
    if (hasSeparateTrim && Math.abs((trimWidth / trimHeight) / trimRatio - 1) <= 0.01) {
      const bleedX = g.bleed * trimWidth / g.width;
      const bleedY = g.bleed * trimHeight / g.height;
      const bleed = trim.x - crop.x >= bleedX - 0.1 && trim.y - crop.y >= bleedY - 0.1
        && crop.x + crop.width - trim.x - trimWidth >= bleedX - 0.1
        && crop.y + crop.height - trim.y - trimHeight >= bleedY - 0.1;
      return {
        bleed, dpi: null, x: g.left - (bleed ? g.bleed : 0), y: g.bottom - (bleed ? g.bleed : 0),
        width: bleed ? bleedWidth : g.width, height: bleed ? bleedHeight : g.height,
        box: {
          left: Math.max(crop.x, trim.x - (bleed ? bleedX : 0)),
          bottom: Math.max(crop.y, trim.y - (bleed ? bleedY : 0)),
          right: Math.min(crop.x + crop.width, trim.x + trimWidth + (bleed ? bleedX : 0)),
          top: Math.min(crop.y + crop.height, trim.y + trimHeight + (bleed ? bleedY : 0)),
        },
      };
    }
  }
  const bleed = Math.abs(imageRatio - bleedRatio) < Math.abs(imageRatio - trimRatio);
  const targetWidth = bleed ? bleedWidth : g.width;
  const targetHeight = bleed ? bleedHeight : g.height;
  if (Math.abs(imageRatio / (targetWidth / targetHeight) - 1) > 0.01) {
    throw new Error("Artwork aspect ratio must match the selected landscape paper, with up to 3 mm bleed.");
  }
  const dpi = art.format !== "pdf" ? Math.floor(Math.min(art.width / targetWidth, art.height / targetHeight) * 72) : null;
  const box = art.format === "pdf"
    ? { left: art.crop.x, bottom: art.crop.y, right: art.crop.x + art.crop.width, top: art.crop.y + art.crop.height }
    : undefined;
  return { bleed, dpi, x: g.left - (bleed ? g.bleed : 0), y: g.bottom - (bleed ? g.bleed : 0), width: targetWidth, height: targetHeight, box };
}

export async function preflightPrintArtwork(file: Blob, paper: Paper) {
  const art = await inspectArtwork(file);
  const placement = artworkPlacement(art, paper);
  return { extension: art.format, dpi: placement.dpi, bleed: placement.bleed };
}

function cropMarks(page: PDFPage, g: ReturnType<typeof printGeometry>) {
  const gap = point(4);
  const length = point(3);
  for (const [x, horizontal] of [[g.left, -1], [g.left + g.width, 1]]) {
    for (const [y, vertical] of [[g.bottom, -1], [g.bottom + g.height, 1]]) {
      page.drawLine({
        start: { x: x + horizontal * gap, y }, end: { x: x + horizontal * (gap + length), y },
        thickness: 0.35, color: BLACK,
      });
      page.drawLine({
        start: { x, y: y + vertical * gap }, end: { x, y: y + vertical * (gap + length) },
        thickness: 0.35, color: BLACK,
      });
    }
  }
}

function fitText(text: string, size: number, maximumWidth: number, measured: number) {
  const fitted = Math.min(size, size * maximumWidth / Math.max(1, measured));
  if (fitted < 8) throw new Error(`"${text}" will print too small. Reduce the safe margin or shorten this name.`);
  return fitted;
}

const browserFont = (weight: string, size: number) =>
  `${weight} ${size}px "DM Sans", ${indicFamilies}, system-ui, sans-serif`;

async function drawText(
  pdf: PDFDocument, page: PDFPage, embedded: { font: PDFFont; characters: Set<number> },
  text: string, x: number, y: number, maximumWidth: number,
  size: number, color: string, weight = "600", watermark = false, yLimits?: [number, number],
) {
  const clampY = (height: number) => yLimits
    ? Math.max(yLimits[0] + height / 2, Math.min(y, yLimits[1] - height / 2))
    : y;
  const fit = (measured: number) => fitText(text, size, maximumWidth, measured);
  if (Array.from(text).every((character) => embedded.characters.has(character.codePointAt(0)!))) {
    const font = embedded.font;
    const fitted = fit(font.widthOfTextAtSize(text, size));
    const height = font.heightAtSize(fitted);
    const ascent = font.heightAtSize(fitted, { descender: false });
    const channels = color.slice(1).match(/.{2}/g)!.map((byte) => parseInt(byte, 16) / 255);
    page.drawText(text, {
      font, size: fitted, color: rgb(channels[0], channels[1], channels[2]),
      x: x - font.widthOfTextAtSize(text, fitted) / 2, y: clampY(height) + height / 2 - ascent,
      opacity: watermark ? 0.42 : 1, rotate: degrees(watermark ? 12 : 0),
    });
    return;
  }
  // The browser shapes names outside the embedded font's character set.
  // Embed those glyphs at 600 dpi so a printer sees the same fallback.
  const scale = 600 / 72;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Text renderer unavailable.");
  const font = (value: number) => browserFont(weight, value);
  await document.fonts.load(font(size), text);
  context.font = font(size);
  const measured = context.measureText(text).width;
  size = fit(measured);
  context.font = font(size);
  const bounds = context.measureText(text);
  const left = Math.max(0, bounds.actualBoundingBoxLeft);
  const right = Math.max(bounds.width, bounds.actualBoundingBoxRight);
  const top = bounds.actualBoundingBoxAscent;
  const bottom = bounds.actualBoundingBoxDescent;
  canvas.width = Math.ceil((left + right + 2) * scale);
  canvas.height = Math.ceil((top + bottom + 2) * scale);
  context.scale(scale, scale);
  context.font = font(size);
  context.fillStyle = color;
  context.fillText(text, left + 1, top + 1);
  const bytes = Uint8Array.from(atob(canvas.toDataURL("image/png").split(",")[1]), (character) => character.charCodeAt(0));
  const image = await pdf.embedPng(bytes);
  const width = canvas.width / scale;
  const height = canvas.height / scale;
  page.drawImage(image, {
    x: x - width / 2, y: clampY(height) - height / 2, width, height,
    opacity: watermark ? 0.42 : 1, rotate: degrees(watermark ? 12 : 0),
  });
  canvas.width = 1;
  canvas.height = 1;
}

export function printSampleRows<T extends { recipient_name: string }>(rows: T[]) {
  const longest = rows.reduce<T | undefined>((first, row) =>
    !first || Array.from(row.recipient_name).length > Array.from(first.recipient_name).length ? row : first, undefined);
  return Array.from(new Set([rows[0], longest, rows[rows.length - 1]].filter((row): row is T => !!row)));
}

async function embedPrintFont(pdf: PDFDocument) {
  const [fontkit, fontAsset] = await Promise.all([import("@pdf-lib/fontkit"), fetch("/fonts/noto-sans-print.ttf")]);
  if (!fontAsset.ok) throw new Error("Could not load the print font.");
  pdf.registerFontkit(fontkit.default);
  const font = await pdf.embedFont(await fontAsset.arrayBuffer(), { subset: true });
  return { font, characters: new Set(font.getCharacterSet()) };
}

/** Finds a name that cannot be printed before the organiser approves the proof. */
export async function checkPrintNames(options: PrintDetails, rows: PrintRecipient[]) {
  const { font, characters } = await embedPrintFont(await PDFDocument.create());
  const context = document.createElement("canvas").getContext("2d");
  const size = options.name_size;
  const maximumWidth = printGeometry(options.paper).width - 2 * point(options.safe_mm);
  for (const { recipient_name: name } of rows) {
    let measured: number;
    if (Array.from(name).every((character) => characters.has(character.codePointAt(0)!))) {
      measured = font.widthOfTextAtSize(name, size);
    } else {
      if (!context) throw new Error("Text renderer unavailable.");
      await document.fonts.load(browserFont("600", size), name);
      context.font = browserFont("600", size);
      measured = context.measureText(name).width;
    }
    fitText(name, size, maximumWidth, measured);
  }
}

export async function renderPrintPdf(
  options: PrintDetails,
  file: Blob,
  rows: PrintRecipient[],
  verifyOrigin: string,
  settings: { proof?: boolean; onProgress?: (done: number) => void } = {},
) {
  if (!rows.length || rows.length > PRINT_SERVER_BATCH_LIMIT) throw new Error("Select 1 to 10,000 certificates.");
  const [art, pdf] = await Promise.all([inspectArtwork(file), PDFDocument.create()]);
  const embedded = await embedPrintFont(pdf);
  pdf.setTitle(options.title + " - " + options.event_name);
  const g = printGeometry(options.paper);
  const placement = artworkPlacement(art, options.paper);
  const { x, y, width, height } = placement;
  const artwork = art.format === "png" ? await pdf.embedPng(art.bytes)
    : art.format === "jpg" ? await pdf.embedJpg(art.bytes)
    : await pdf.embedPage(art.page, placement.box);
  const safe = point(options.safe_mm);
  const qrSize = point(QR_MM);
  const printLabelX = g.left + g.width / 2;
  const qrX = g.left + g.width - safe - qrSize;
  const qrY = g.bottom + safe;
  const renderQr = async (path: string) => {
    const qr = await QRCode.toDataURL(new URL(path, verifyOrigin).toString(), {
      scale: 4, margin: 4, errorCorrectionLevel: "M",
    });
    return pdf.embedPng(Uint8Array.from(atob(qr.split(",")[1]), (character) => character.charCodeAt(0)));
  };
  const sampleQr = settings.proof ? await renderQr("/verify") : null;
  for (const [index, row] of rows.entries()) {
    const page = pdf.addPage([g.pageWidth, g.pageHeight]);
    page.setTrimBox(g.left, g.bottom, g.width, g.height);
    page.setBleedBox(g.left - g.bleed, g.bottom - g.bleed, g.width + 2 * g.bleed, g.height + 2 * g.bleed);
    if (art.format !== "pdf") page.drawImage(artwork as Awaited<ReturnType<PDFDocument["embedPng"]>>, { x, y, width, height });
    else page.drawPage(artwork as Awaited<ReturnType<PDFDocument["embedPage"]>>, { x, y, width, height });
    cropMarks(page, g);
    await drawText(pdf, page, embedded, row.recipient_name, printLabelX,
      g.bottom + g.height * (1 - options.name_y / 100), g.width - 2 * safe, options.name_size, options.name_color,
      "600", false, [qrY + qrSize + point(2), g.bottom + g.height - safe]);
    if (settings.proof) {
      await drawText(pdf, page, embedded, "PROOF · DO NOT PRINT", printLabelX, g.bottom + g.height * 0.63,
        g.width / 2, 32, "#9e2424", "700", true);
    }
    const image = sampleQr ?? await renderQr("/verify/" + row.verification_token);
    page.drawImage(image, { x: qrX, y: qrY, width: qrSize, height: qrSize });
    await drawText(pdf, page, embedded, row.serial_number, printLabelX, g.bottom + safe + point(3),
      (qrX - printLabelX - point(3)) * 2, 9, options.name_color, "400");
    if (settings.onProgress && (index % 5 === 0 || index === rows.length - 1)) {
      settings.onProgress(index + 1);
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    }
  }
  return pdfBlob(await pdf.save());
}

function pdfBlob(bytes: Uint8Array) {
  const copy = new Uint8Array(bytes);
  return new Blob([copy.buffer], { type: "application/pdf" });
}

async function copyPrintPage(source: PDFDocument, index: number) {
  const output = await PDFDocument.create();
  const [page] = await output.copyPages(source, [index]);
  output.addPage(page);
  return output.save();
}

export async function extractPrintPage(file: Blob, index: number) {
  const pdf = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()));
  if (index < 0 || index >= pdf.getPageCount()) throw new Error("Certificate is missing from the press file.");
  return pdfBlob(await copyPrintPage(pdf, index));
}

export function printManifest(rows: PrintRecipient[]) {
  return Papa.unparse(rows.map((row, index) => ({
    page: index + 1,
    attendee_id: row.attendee_id,
    recipient_name: row.recipient_name,
    serial: row.serial_number,
    file: certificateFileName(row.recipient_name, row.serial_number),
  })), { escapeFormulae: true });
}

export async function createPrintZip(file: Blob, rows: PrintRecipient[], onProgress: (done: number) => void) {
  const pdf = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()));
  if (pdf.getPageCount() !== rows.length) throw new Error("Press file and manifest do not match.");
  const zip = createZip();
  await zip.add("print.pdf", file);
  await zip.add("manifest.csv", new Blob([printManifest(rows)], { type: "text/csv" }));
  let zipBytes = file.size;
  for (const [index, row] of rows.entries()) {
    const bytes = await copyPrintPage(pdf, index);
    zipBytes += bytes.length;
    if (zipBytes > MAX_ZIP_BYTES) throw new Error("Individual PDFs exceed 3.8 GB. Download the press PDF and manifest.");
    await zip.add("certificates/" + certificateFileName(row.recipient_name, row.serial_number), pdfBlob(bytes));
    if (index % 5 === 0 || index === rows.length - 1) {
      onProgress(index + 1);
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    }
  }
  return zip.finish();
}

