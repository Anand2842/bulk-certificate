import { helveticaAdvances } from "./certificate-helvetica-advances";
import {
  computeFieldLayout, computePdfTextX, getBaselineOffset, getTextAnchorTop, getTextAnchorTransform,
  LINE_HEIGHT_RATIO, type FieldLayoutOptions,
} from "./certificate-layout";

const vectorFamily = "Arial, Helvetica, sans-serif";
const shapedFamily = `"Noto Sans Devanagari", ${vectorFamily}`;
export const certificateTextDefaults = {
  qrCaption: { text: "Scan to verify", fontSize: 7, gap: 2 },
  brandedQrCaption: { text: "Scan to verify · Qertiva", fontSize: 7, gap: 2 },
  certificateId: { fontSize: 9 },
  issuer: { fontSize: 10, fontWeight: "bold" },
} as const;

let fontsReady: Promise<void> | undefined;
let measureContext: CanvasRenderingContext2D | null = null;

export function loadCertificateTextFonts() {
  if (typeof document === "undefined" || !document.fonts) return Promise.resolve();
  return fontsReady ??= Promise.all([
    document.fonts.load('400 24px "Noto Sans Devanagari"', "प्रज्ञा"),
    document.fonts.load('700 24px "Noto Sans Devanagari"', "प्रज्ञा"),
  ]).then((faces) => {
    if (faces.some((matches) => !matches.length)) throw new Error("Certificate Devanagari font is unavailable.");
  }).catch((error) => {
    fontsReady = undefined;
    throw error;
  });
}

export function certificateCanvasFont(fontSize: number, isBold: boolean) {
  return `${isBold ? 700 : 400} ${fontSize}px ${shapedFamily}`;
}

export type CertificateTextSettings = Omit<FieldLayoutOptions, "text" | "measure"> & { fontWeight?: string | null };

export function layoutCertificateText(text: string, settings: CertificateTextSettings) {
  const isBold = settings.fontWeight === "bold";
  const vector = Array.from(text).every((character) => helveticaAdvances[character.codePointAt(0)!] !== undefined);
  const weight = isBold ? 1 : 0;
  const measure = (value: string, size: number) => {
    if (vector) {
      let units = 0;
      // PDF drawText emits an unkerned text run. Sum its glyph advances.
      for (const character of value) units += helveticaAdvances[character.codePointAt(0)!][weight];
      return units * size / 1000;
    }
    measureContext ??= document.createElement("canvas").getContext("2d");
    if (!measureContext) throw new Error("The browser could not measure certificate text.");
    measureContext.font = certificateCanvasFont(size, isBold);
    return measureContext.measureText(value).width;
  };
  const fitted = computeFieldLayout({ ...settings, text, measure });
  const lineHeight = fitted.fontSize * LINE_HEIGHT_RATIO;
  const lines = fitted.lines.map((value, index) => ({
    text: value,
    width: measure(value, fitted.fontSize),
    baseline: getBaselineOffset(fitted.fontSize) + index * lineHeight,
  }));
  return {
    ...fitted,
    bold: isBold,
    vector,
    fontFamily: vector ? vectorFamily : shapedFamily,
    width: settings.maxWidth > 0 ? settings.maxWidth : Math.max(24, ...lines.map((line) => line.width)),
    height: lineHeight * lines.length,
    lines,
  };
}

export type CertificateTextLayout = ReturnType<typeof layoutCertificateText>;

export function certificateTextAnchorStyle(layout: CertificateTextLayout, x: number, y: number, align: string, verticalAlign: string) {
  return {
    left: `${x}%`,
    top: getTextAnchorTop(y, layout.fontSize, verticalAlign),
    transform: getTextAnchorTransform(align, verticalAlign),
  };
}

const svgNamespace = "http://www.w3.org/2000/svg";

export function createCertificateTextSvg(layout: CertificateTextLayout, align: string) {
  const svg = document.createElementNS(svgNamespace, "svg");
  svg.setAttribute("width", String(layout.width));
  svg.setAttribute("height", String(layout.height));
  Object.assign(svg.style, {
    display: "block",
    overflow: "visible",
    fontFamily: layout.fontFamily,
    fontSize: `${layout.fontSize}px`,
    fontWeight: layout.bold ? "700" : "400",
    fontKerning: layout.vector ? "none" : "auto",
    fontVariantLigatures: layout.vector ? "none" : "normal",
    whiteSpace: "pre",
  });
  const textAlign = align === "center" || align === "right" ? align : "left";
  const anchor = textAlign === "center" ? 50 : textAlign === "right" ? 100 : 0;
  for (const line of layout.lines) {
    const text = document.createElementNS(svgNamespace, "text");
    text.textContent = line.text;
    text.setAttribute("x", String(computePdfTextX(layout.width, anchor, line.width, textAlign)));
    text.setAttribute("y", String(line.baseline));
    text.setAttribute("fill", "currentColor");
    text.setAttribute("dominant-baseline", "alphabetic");
    if (line.width > 0) {
      text.setAttribute("textLength", String(line.width));
      text.setAttribute("lengthAdjust", "spacingAndGlyphs");
    }
    svg.appendChild(text);
  }
  return svg;
}
