import { rgb, type PDFDocument, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { certificateCanvasFont, layoutCertificateText } from "./certificate-text";
import { fillBody, pageHeadings, type ExtraPage, type Headings } from "./extra-pages";

export const extraPageSize = { width: 595, height: 842 }; // A4, whatever the certificate's own size
const margin = 48;
const inside = extraPageSize.width - 2 * margin;
const contentTop = 122;
const contentBottom = 690;

type Style = { size: number; bold?: boolean; align?: "left" | "center" | "right"; color?: string; lines?: number };
type Fonts = { regular: PDFFont; bold: PDFFont };
/** Pictures of shaped text, kept for the whole batch: headings repeat on every recipient's page. */
export type ShapedText = Map<string, { png: string; width: number; height: number; left: number; below: number }>;

const paint = (hex: string) => rgb(...[1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255) as [number, number, number]);

/** Draws text by its top left corner, in points from the top of the page. */
export function pageWriter(pdf: PDFDocument, fonts: Fonts, shaped: ShapedText) {
  const embedded = new Map<string, Promise<PDFImage>>();
  const layout = (value: string, width: number, { size, bold, lines = 1 }: Style) => layoutCertificateText(value, {
    fontSize: size, maxWidth: width, minFontSize: Math.min(size, 5), maxLines: lines, fitMode: "shrink_wrap", fontWeight: bold ? "bold" : "normal",
  });

  function picture(text: string, size: number, bold: boolean, color: string) {
    const key = `${size}|${bold}|${color}|${text}`;
    const known = shaped.get(key);
    if (known) return { key, ...known };
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The browser could not render certificate text.");
    const font = certificateCanvasFont(size, bold);
    context.font = font;
    const bounds = context.measureText(text);
    const left = Math.ceil(Math.max(0, bounds.actualBoundingBoxLeft)) + 1;
    const below = Math.ceil(Math.max(0, bounds.actualBoundingBoxDescent)) + 1;
    const width = left + Math.ceil(bounds.actualBoundingBoxRight) + 1;
    const height = below + Math.ceil(bounds.actualBoundingBoxAscent) + 1;
    const scale = 3;
    canvas.width = width * scale;
    canvas.height = height * scale;
    context.scale(scale, scale);
    context.font = font;
    context.fillStyle = color;
    context.fillText(text, left, height - below);
    const drawn = { png: canvas.toDataURL("image/png"), width, height, left, below };
    shaped.set(key, drawn);
    return { key, ...drawn };
  }

  return {
    height: (value: string, width: number, style: Style) => value ? layout(value, width, style).height : 0,
    async text(page: PDFPage, value: string, x: number, top: number, width: number, style: Style) {
      if (!value) return 0;
      const { align = "left", color = "#1c1c1c" } = style;
      const fitted = layout(value, width, style);
      for (const line of fitted.lines) {
        const left = x + (align === "center" ? (width - line.width) / 2 : align === "right" ? width - line.width : 0);
        const y = extraPageSize.height - top - line.baseline;
        if (fitted.vector) page.drawText(line.text, { x: left, y, size: fitted.fontSize, font: style.bold ? fonts.bold : fonts.regular, color: paint(color) });
        else if (line.text) {
          const drawn = picture(line.text, fitted.fontSize, Boolean(style.bold), color);
          const image = embedded.get(drawn.key) ?? pdf.embedPng(drawn.png);
          embedded.set(drawn.key, image);
          page.drawImage(await image, { x: left - drawn.left, y: y - drawn.below, width: drawn.width, height: drawn.height });
        }
      }
      return fitted.height;
    },
  };
}
type Writer = ReturnType<typeof pageWriter>;

const both = (page: ExtraPage, heading: keyof Headings) =>
  page.language ? `${pageHeadings.en[heading]} · ${pageHeadings[page.language][heading]}` : pageHeadings.en[heading];
const rule = (page: PDFPage, top: number, color: string, thickness = 0.5) => page.drawLine({
  start: { x: margin, y: extraPageSize.height - top }, end: { x: margin + inside, y: extraPageSize.height - top }, thickness, color: paint(color) });

type Frame = { issuer: string; color: string; logo?: PDFImage | null; signature?: PDFImage | null; seal?: PDFImage | null };

/** Everything that is the same for every recipient: the issuer, the title, the signature and the seal. */
export async function drawPageFrame(pdfPage: PDFPage, page: ExtraPage, writer: Writer, { issuer, color, logo, signature, seal }: Frame) {
  const place = (image: PDFImage, x: number, top: number, width: number, height: number) => {
    const { width: w, height: h } = image.scaleToFit(width, height);
    pdfPage.drawImage(image, { x: x + (width - w) / 2, y: extraPageSize.height - top - (height + h) / 2, width: w, height: h });
  };
  if (logo) place(logo, margin, 32, 90, 40);
  await writer.text(pdfPage, issuer, margin + (logo ? 100 : 0), 40, inside - (logo ? 100 : 0), { size: 15, bold: true, color, align: logo ? "right" : "left" });
  rule(pdfPage, 80, color, 1.5);
  await writer.text(pdfPage, page.title, margin, 90, inside, { size: 18, bold: true });
  if (signature) place(signature, margin, 706, 130, 40);
  pdfPage.drawLine({ start: { x: margin, y: extraPageSize.height - 750 }, end: { x: margin + 170, y: extraPageSize.height - 750 }, thickness: 0.5, color: paint("#808080") });
  await writer.text(pdfPage, page.signedBy ?? "", margin, 753, 190, { size: 9, bold: true });
  await writer.text(pdfPage, both(page, "signature"), margin, page.signedBy ? 766 : 753, 190, { size: 8, color: "#555555" });
  if (seal) place(seal, 262, 702, 70, 70);
}

type Values = { name: string; code: string; issuedOn: string; issuer: string; data: Record<string, string> };

/** One recipient's text, table and lines. It is drawn smaller when there is more than the page holds at full size. */
export async function drawPageContent(pdfPage: PDFPage, page: ExtraPage, writer: Writer, values: Values, color: string) {
  const second = page.language && page.title === pageHeadings.en[page.kind] ? pageHeadings[page.language][page.kind] : "";
  const value = (key?: string) => key ? values.data[key] ?? "" : "";
  const body = (page.body ? fillBody(page.body, { ...values.data, recipient_name: values.name, issuer: values.issuer }) : "").split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const columns = (["marks", "outOf", "grade", "credits"] as const).filter((role) => page.subjects.some((subject) => subject[role]));
  const subjects = page.subjects.filter((subject) => columns.some((role) => value(subject[role]))); // a subject this person did not take
  const details = page.details.filter(({ key }) => value(key));
  const remarks = value(page.remarks);
  const cell = 78;
  const subjectWidth = inside - columns.length * cell;

  /** Draws, or only measures when `draw` is false. Returns where the content ends. */
  const run = async (scale: number, draw: boolean) => {
    const put = async (text: string, x: number, top: number, width: number, style: Style) => {
      const sized = { ...style, size: style.size * scale };
      return draw ? writer.text(pdfPage, text, x, top, width, sized) : writer.height(text, width, sized);
    };
    let top = contentTop - (second ? 8 : 0);
    if (second) top += await put(second, margin, top, inside, { size: 13, color: "#555555" }) + 8;
    const facts: [string, string, boolean][] = [[both(page, "issuedTo"), values.name, true], [both(page, "issuedOn"), values.issuedOn, false], [both(page, "code"), values.code, false]];
    for (const [label, text, bold] of facts) {
      const height = await put(text, margin + 210, top, inside - 210, { size: bold ? 12 : 10, bold, lines: bold ? 2 : 1 });
      await put(label, margin, top + (bold ? 1.5 * scale : 0), 200, { size: 10, color: "#555555" });
      top += height + 3 * scale;
    }
    top += 12 * scale;
    for (const paragraph of body) top += await put(paragraph, margin, top, inside, { size: 11, lines: 30 }) + 8 * scale;
    if (subjects.length) {
      top += 6 * scale;
      const heading = page.language ? 32 * scale : 20 * scale;
      if (draw) pdfPage.drawRectangle({ x: margin, y: extraPageSize.height - top - heading, width: inside, height: heading, color: paint(color), opacity: 0.1 });
      for (const [index, role] of (["subject", ...columns] as const).entries()) {
        const [x, width] = index ? [margin + subjectWidth + (index - 1) * cell, cell - 6] : [margin + 6, subjectWidth - 12];
        const align = index ? "right" as const : "left" as const;
        await put(pageHeadings.en[role], x, top + 4 * scale, width, { size: 9, bold: true, align });
        if (page.language) await put(pageHeadings[page.language][role], x, top + 16 * scale, width, { size: 9, align, color: "#555555" });
      }
      top += heading;
      for (const subject of subjects) {
        await put(subject.name, margin + 6, top + 4 * scale, subjectWidth - 12, { size: 10 });
        for (const [index, role] of columns.entries()) await put(value(subject[role]), margin + subjectWidth + index * cell, top + 4 * scale, cell - 6, { size: 10, align: "right", bold: role === "marks" });
        top += 21 * scale;
        if (draw) rule(pdfPage, top, "#cccccc");
      }
      top += 14 * scale;
    }
    for (const { label, key } of details) {
      const height = await put(value(key), margin + 210, top, inside - 210, { size: 10, bold: true, lines: 2 });
      await put(label, margin, top, 200, { size: 10, color: "#555555" });
      top += height + 5 * scale;
    }
    if (remarks) {
      top += 6 * scale;
      top += await put(both(page, "remarks"), margin, top, inside, { size: 9, color: "#555555" }) + 2 * scale;
      top += await put(remarks, margin, top, inside, { size: 10, lines: 8 });
    }
    return top;
  };
  let scale = 1;
  while (scale > 0.3 && await run(scale, false) > contentBottom) scale -= 0.05;
  await run(scale, true);
}
