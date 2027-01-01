import { certificateFieldWidth, certificatePage } from "./certificate-page";
import { computePdfBaselineY, computePdfTextX, normalizeVerticalAlign, resolveFieldValue, type RecipientDescriptor } from "./certificate-layout";
import { certificateTextDefaults, layoutCertificateText, type CertificateTextLayout } from "./certificate-text";
import type { PreviewField, PreviewTemplate } from "@/components/CertificatePreview";

/** Text that had to shrink below this, in points on an A4 page, is hard to read in print. */
export const READABLE_SIZE = 12;

type Box = { left: number; right: number; top: number; bottom: number };
export type FieldFit = {
  key: string;
  label: string;
  /** The hardest row for this field: one that does not fit, then one that prints small, then the widest. */
  row: number;
  value: string;
  state: "fits" | "small" | "over";
  fontSize: number;
  /** Every row in the same state. */
  rows: number[];
};

const rank = { fits: 0, small: 1, over: 2 };
const touch = (a: Box, b: Box) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;

/** The area the letters cover, from the same positions the PDF is drawn with. */
function textBox(layout: CertificateTextLayout, page: { width: number; height: number }, x: number, y: number, align: string, vertical?: string | null): Box {
  const width = Math.max(...layout.lines.map((line) => line.width));
  const left = computePdfTextX(page.width, x, width, align === "center" || align === "right" ? align : "left");
  const baseline = (line: number) => page.height - computePdfBaselineY(page.height, y, layout.fontSize, layout.lines.length, line, normalizeVerticalAlign(vertical));
  return { left, right: left + width, top: baseline(0) - layout.fontSize * 0.72, bottom: baseline(layout.lines.length - 1) + layout.fontSize * 0.21 };
}

/** What every certificate carries besides its fields: the QR code and the certificate number. */
function fixedBoxes(template: PreviewTemplate, page: { width: number; height: number }) {
  const boxes: Box[] = [];
  if (template.show_qr_code !== false) {
    const half = Math.max(24, Math.min(240, Number(template.qr_size ?? 80))) / 2;
    const x = Number(template.qr_code_x ?? 90) / 100 * page.width, y = Number(template.qr_code_y ?? 90) / 100 * page.height;
    boxes.push({ left: x - half, right: x + half, top: y - half, bottom: y + half });
  }
  if (template.show_certificate_id !== false) {
    boxes.push(textBox(layoutCertificateText("Certificate ID: QRT-2026-0000000000000000", certificateTextDefaults.certificateId),
      page, Number(template.cert_id_x ?? 50), Number(template.cert_id_y ?? 90), "center"));
  }
  return boxes;
}

/** Measures every recipient against the design. Returns one entry for each field, hardest first. Load the fonts before calling. */
export function checkFit(template: PreviewTemplate, fields: PreviewField[], recipients: RecipientDescriptor[]): FieldFit[] {
  const page = certificatePage(template.width_px, template.height_px);
  const readable = READABLE_SIZE * Math.max(1, Math.max(page.width, page.height) / 842);
  const fixed = fixedBoxes(template, page);
  const found = new Map<PreviewField, FieldFit & { width: number }>();
  const measured = fields.map(() => new Map<string, CertificateTextLayout>());

  recipients.forEach((recipient, row) => {
    const texts = fields.flatMap((field, index) => {
      const value = resolveFieldValue({ fieldKey: field.field_key, label: field.label }, recipient);
      if (!value) return [];
      const layout = measured[index].get(value) ?? layoutCertificateText(value, {
        fontSize: field.font_size, fontWeight: field.font_weight, maxWidth: certificateFieldWidth(field.max_width, page.width),
        minFontSize: field.min_font_size, maxLines: field.max_lines ?? (field.field_key === "recipient_name" ? 2 : 1), fitMode: field.fit_mode,
      });
      measured[index].set(value, layout);
      return [{ field, value, layout, box: textBox(layout, page, Number(field.x_position), Number(field.y_position), field.text_align, field.vertical_align) }];
    });
    for (const text of texts) {
      const { field, value, layout, box } = text;
      const over = layout.overflow || box.left < -1 || box.top < -1 || box.right > page.width + 1 || box.bottom > page.height + 1
        || fixed.some((other) => touch(box, other)) || texts.some((other) => other !== text && touch(box, other.box));
      const state = over ? "over" : layout.fontSize < Math.min(field.font_size, readable) ? "small" : "fits";
      const width = layout.lines.reduce((sum, line) => sum + line.width, 0) / layout.fontSize;
      const worst = found.get(field);
      const harder = worst ? rank[state] - rank[worst.state] : 1;
      if (harder > 0 || (harder === 0 && width > worst!.width)) {
        found.set(field, {
          key: field.id, label: field.label.includes("{{") ? "Text" : field.label, row, value, state, width, fontSize: layout.fontSize,
          rows: harder > 0 ? [row] : [...worst!.rows, row],
        });
      } else if (harder === 0) worst!.rows.push(row);
    }
  });

  const names = (key: PreviewField) => Number(key.field_key === "recipient_name");
  return [...found].sort(([a, x], [b, y]) => rank[y.state] - rank[x.state] || names(b) - names(a)).map(([, fit]) => fit);
}
