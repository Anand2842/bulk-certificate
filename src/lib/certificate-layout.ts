/**
 * Shared certificate layout engine.
 * Both the HTML preview and the PDF generator use these constants and
 * functions so that coordinates, wrapping, and alignment are identical.
 */

// ── Shared constants ──────────────────────────────────────────────
/** Line-height multiplier applied to fontSize. Both preview CSS and PDF must use this. */
export const LINE_HEIGHT_RATIO = 1.3;
export const CERTIFICATE_FONT_FAMILY = 'Arial, Helvetica, "Noto Sans Devanagari", sans-serif';

/**
 * Approximate ascent ratio for Helvetica / Arial (used to convert
 * CSS-centred position → PDF baseline position).
 * Helvetica ascent = 718/1000 ≈ 0.718, descent = 207/1000 ≈ 0.207.
 */
const ASCENT_RATIO = 0.75; // slightly rounded for cross-browser safety

export function fitSingleLineFontSize(size: number, width: number, maxWidth: number | null | undefined) {
  return maxWidth && maxWidth > 0 && width > maxWidth ? size * maxWidth / width : size;
}

export type TextFitMode = "shrink" | "wrap" | "shrink_wrap";

export interface FieldLayoutOptions {
  text: string;
  fontSize: number;
  maxWidth?: number | null;
  minFontSize?: number | null;
  maxLines?: number | null;
  fitMode?: string | null;
  /** Width of the whole string at `fontSize`. */
  measure: (text: string) => number;
}

export interface FieldLayout {
  fontSize: number;
  lines: string[];
  overflow: boolean;
}

export type HorizontalTextAlign = "left" | "center" | "right";
export type VerticalTextAlign = "top" | "middle" | "bottom" | "baseline";

export const normalizeVerticalAlign = (verticalAlign: string | null | undefined): VerticalTextAlign => {
  return verticalAlign === "top" || verticalAlign === "bottom" || verticalAlign === "baseline"
    ? verticalAlign
    : "middle";
};

export const getBaselineOffset = (fontSize: number): number => {
  const lineHeight = fontSize * LINE_HEIGHT_RATIO;
  return (lineHeight - fontSize) / 2 + fontSize * ASCENT_RATIO;
};

export const getTextAnchorTransform = (
  textAlign: string | null | undefined,
  verticalAlign: string | null | undefined = "middle",
): string => {
  const y =
    normalizeVerticalAlign(verticalAlign) === "middle"
      ? "-50%"
      : normalizeVerticalAlign(verticalAlign) === "bottom"
        ? "-100%"
        : "0";
  switch (textAlign) {
    case "right":
      return `translate(-100%, ${y})`;
    case "center":
      return `translate(-50%, ${y})`;
    default:
      return `translate(0, ${y})`;
  }
};

export const getTextAnchorTop = (
  yPct: number,
  fontSize: number,
  verticalAlign: string | null | undefined = "middle",
): string => {
  if (normalizeVerticalAlign(verticalAlign) === "baseline") {
    return `calc(${yPct}% - ${getBaselineOffset(fontSize)}px)`;
  }
  return `${yPct}%`;
};

// ── Text sanitisation ────────────────────────────────────────────
/**
 * Flatten control characters and whitespace while preserving names and script.
 */
export const sanitizeText = (text: unknown): string => {
  if (text === null || text === undefined) return "";
  const str = typeof text === "string" ? text : String(text);
  return str.normalize("NFC").replace(/[\p{Cc}\s]+/gu, " ").trim();
};

// ── Field value resolution ────────────────────────────────────────
export interface FieldDescriptor {
  fieldKey: string;
  label: string;
}

export interface RecipientDescriptor {
  recipientName: string;
  recipientData: Record<string, string>;
}

/**
 * Single source of truth for resolving a field's display value.
 * Used identically in the preview component and the PDF generator.
 */
export const resolveFieldValue = (field: FieldDescriptor, data: RecipientDescriptor): string => {
  if (field.fieldKey === "recipient_name") {
    const raw =
      data.recipientName && data.recipientName !== "Unknown"
        ? data.recipientName
        : data.recipientData["recipient_name"] ||
          data.recipientData["name"] ||
          data.recipientData["NAME"] ||
          Object.entries(data.recipientData).find(
            ([k]) => k.toLowerCase().includes("name") && !k.toLowerCase().includes("org"),
          )?.[1] ||
          "Unknown";
    return sanitizeText(raw);
  }

  const isTemplateText = field.label.includes("{{");
  if (isTemplateText) {
    const result = field.label.replace(/\{\{([^}]+)\}\}/g, (_, key) => {
      const k = key.trim();
      return (
        data.recipientData[k] ||
        Object.entries(data.recipientData).find(([rk]) => rk.toLowerCase() === k.toLowerCase())?.[1] ||
        ""
      );
    });
    return sanitizeText(result);
  }

  const raw =
    data.recipientData[field.fieldKey] ||
    Object.entries(data.recipientData).find(([rk]) => rk.toLowerCase() === field.fieldKey.toLowerCase())?.[1] ||
    "";
  return sanitizeText(raw);
};

// ── Background "cover" scaling ────────────────────────────────────
export interface CoverDimensions {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Compute draw dimensions that replicate CSS `background-size: cover`.
 * The image is scaled so that the shortest axis fills the canvas and
 * the overflow is cropped equally on both sides.
 */
export const computeCoverDimensions = (
  imgWidth: number,
  imgHeight: number,
  canvasWidth: number,
  canvasHeight: number,
): CoverDimensions => {
  const imgRatio = imgWidth / imgHeight;
  const canvasRatio = canvasWidth / canvasHeight;

  let drawWidth: number;
  let drawHeight: number;

  if (imgRatio > canvasRatio) {
    // Image is wider than canvas → match heights, crop sides
    drawHeight = canvasHeight;
    drawWidth = drawHeight * imgRatio;
  } else {
    // Image is taller → match widths, crop top/bottom
    drawWidth = canvasWidth;
    drawHeight = drawWidth / imgRatio;
  }

  return {
    x: (canvasWidth - drawWidth) / 2,
    y: (canvasHeight - drawHeight) / 2,
    width: drawWidth,
    height: drawHeight,
  };
};

// ── Text baseline computation (PDF) ──────────────────────────────
/**
 * Convert the preview's vertical anchor into a PDF text baseline.
 *
 * PDF y-axis runs bottom→up while CSS runs top→down.
 *
 * @param canvasH   Total canvas height (px / PDF units)
 * @param yPct      Y percentage (0–100) measured from CSS top
 * @param fontSize  Font size (px / PDF units)
 * @param totalLines Number of wrapped lines
 * @param lineIndex  Current line index (0-based)
 * @param verticalAlign Saved template anchor
 * @returns y coordinate for pdf-lib drawText (baseline)
 */
export const computePdfBaselineY = (
  canvasH: number,
  yPct: number,
  fontSize: number,
  totalLines: number,
  lineIndex: number,
  verticalAlign?: VerticalTextAlign,
): number => {
  const lineHeight = fontSize * LINE_HEIGHT_RATIO;
  const totalH = totalLines * lineHeight;
  const anchorY = canvasH - (yPct / 100) * canvasH;

  if (verticalAlign === "baseline") return anchorY - lineIndex * lineHeight;
  const blockOffset = verticalAlign === "top" ? 0 : verticalAlign === "bottom" ? totalH : totalH / 2;
  return anchorY + blockOffset - lineIndex * lineHeight - getBaselineOffset(fontSize);
};

// ── Text X position (PDF) ────────────────────────────────────────
/**
 * Compute x position for a line of text matching CSS text-align +
 * translate(-50%) centring on the anchor point.
 */
export const computePdfTextX = (
  canvasW: number,
  xPct: number,
  lineWidth: number,
  textAlign: "left" | "center" | "right",
): number => {
  const anchor = (xPct / 100) * canvasW;
  switch (textAlign) {
    case "center":
      return anchor - lineWidth / 2;
    case "right":
      return anchor - lineWidth;
    default:
      return anchor;
  }
};

// ── Word-wrap (shared) ───────────────────────────────────────────
/**
 * Word-wrap text to fit within maxWidth.
 * `measure` is a function that returns the pixel width of a string
 * (injected so both the PDF font and browser canvas can be used).
 */
export const wrapText = (text: string, measure: (s: string) => number, maxWidth: number): string[] => {
  const words = sanitizeText(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let currentLine = "";

  const pushLongWord = (word: string): string => {
    let chunk = "";
    for (const character of Array.from(word)) {
      const test = chunk + character;
      if (chunk && measure(test) > maxWidth) {
        lines.push(chunk);
        chunk = character;
      } else {
        chunk = test;
      }
    }
    return chunk;
  };

  for (const word of words) {
    const testLine = currentLine ? `${currentLine} ${word}` : word;
    if (measure(testLine) <= maxWidth) {
      currentLine = testLine;
      continue;
    }
    if (currentLine) {
      lines.push(currentLine);
      currentLine = "";
    }
    currentLine = measure(word) <= maxWidth ? word : pushLongWord(word);
  }
  if (currentLine) lines.push(currentLine);
  return lines.length > 0 ? lines : [""];
};

const normalizeFitMode = (fitMode: string | null | undefined): TextFitMode => {
  return fitMode === "shrink" || fitMode === "wrap" ? fitMode : "shrink_wrap";
};

/**
 * Single source of truth for field fitting. The browser preview measures with
 * canvas and the PDF renderer measures with the embedded font, but both use
 * this algorithm and therefore choose the same font size and line breaks.
 */
export const computeFieldLayout = (options: FieldLayoutOptions): FieldLayout => {
  const text = sanitizeText(options.text);
  const baseSize = Math.max(1, options.fontSize);
  const maxWidth = options.maxWidth && options.maxWidth > 0 ? options.maxWidth : null;
  const maxLines = Math.max(1, Math.min(6, Math.round(options.maxLines ?? 1)));
  const minSize = Math.max(4, Math.min(baseSize, options.minFontSize ?? 8));
  const mode = normalizeFitMode(options.fitMode);

  if (!text) return { fontSize: baseSize, lines: [""], overflow: false };
  if (!maxWidth) return { fontSize: baseSize, lines: [text], overflow: false };

  const widthAt = (value: string, size: number) => options.measure(value) * size / baseSize;

  if (mode === "shrink") {
    const measured = options.measure(text);
    const fitted = Math.min(baseSize, Math.max(minSize, baseSize * maxWidth / Math.max(1, measured)));
    return {
      fontSize: fitted,
      lines: [text],
      overflow: fitted <= minSize + 0.01 && measured * fitted / baseSize > maxWidth + 0.5,
    };
  }

  const baseLines = wrapText(text, (value) => widthAt(value, baseSize), maxWidth);
  if (baseLines.length <= maxLines) {
    return { fontSize: baseSize, lines: baseLines, overflow: false };
  }
  if (mode === "wrap") {
    return { fontSize: baseSize, lines: baseLines, overflow: true };
  }

  let low = minSize;
  let high = baseSize;
  let best = minSize;
  while (high - low > 0.25) {
    const size = (low + high) / 2;
    const candidate = wrapText(text, (value) => widthAt(value, size), maxWidth);
    if (candidate.length <= maxLines) {
      low = size;
      best = size;
    } else {
      high = size;
    }
  }

  const lines = wrapText(text, (value) => widthAt(value, best), maxWidth);
  return { fontSize: best, lines, overflow: lines.length > maxLines };
};
