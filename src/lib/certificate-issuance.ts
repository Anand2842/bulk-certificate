import type { PreviewField, PreviewTemplate } from "@/components/CertificatePreview";
import type { GenerationConfig } from "./certificate-generator";
import { sanitizeText } from "./certificate-layout";
import { certificatePage } from "./certificate-page";

/** `title` is what the certificate itself says, for designs whose name is only a style. */
export type IssuanceTemplate = PreviewTemplate & { name: string; title?: string };
export type RecipientRow = Record<string, string>;

export const MAX_CERTIFICATE_BATCH_SIZE = 10_000;

export const normalizeSpreadsheetLabel = (value: string) => value.toLowerCase().replace(/[\s_\-.]+/g, "");

export function certificateEntryFields(fields: PreviewField[]) {
  const entries = new Map<string, string>();
  for (const field of fields) {
    if (field.field_key !== "recipient_name" && !field.label.includes("{{")) entries.set(field.field_key, field.label);
    for (const [, key] of field.label.matchAll(/\{\{(\w+)\}\}/g)) {
      if (key !== "recipient_name" && !entries.has(key)) entries.set(key, key.replace(/_/g, " "));
    }
  }
  return Array.from(entries, ([key, label]) => ({ key, label }));
}

export function verificationFieldMapping(publicHeaders: string[], fieldMapping: Record<string, string>) {
  const fields = Object.entries(fieldMapping);
  const usedKeys = new Set(Object.keys(fieldMapping).map(normalizeSpreadsheetLabel));
  for (const key of ["name", "email", "recipient_name", "recipient_email"]) usedKeys.add(normalizeSpreadsheetLabel(key));
  return publicHeaders.map((header) => {
    const existing = fields.find(([key, column]) =>
      column === header && !["name", "email", "recipientname", "recipientemail"].includes(normalizeSpreadsheetLabel(key))
    );
    if (existing) return { header, key: existing[0] };
    let key = header;
    while (usedKeys.has(normalizeSpreadsheetLabel(key))) key = `${key}_public`;
    usedKeys.add(normalizeSpreadsheetLabel(key));
    return { header, key };
  });
}

export function mapCertificateRecipient(
  row: RecipientRow,
  nameColumn: string,
  emailColumn: string,
  fieldMapping: Record<string, string>,
  publicFields: ReturnType<typeof verificationFieldMapping>,
  phoneColumn = "",
) {
  const values = Object.entries(fieldMapping).filter(([, column]) => column && row[column] != null)
    .map(([key, column]) => [key, sanitizeText(row[column])]);
  for (const { key, header } of publicFields) {
    if (row[header] != null) values.push([key, sanitizeText(row[header])]);
  }
  return {
    recipientName: sanitizeText(row[nameColumn]).trim() || "Unknown",
    recipientEmail: emailColumn ? sanitizeText(row[emailColumn]) : undefined,
    recipientPhone: phoneColumn ? sanitizeText(row[phoneColumn]) : undefined,
    recipientData: Object.fromEntries(values),
  };
}

export function certificateGenerationConfig(
  template: IssuanceTemplate,
  fields: PreviewField[],
  organizationName: string,
  organizationColor: string | null,
  issueDate: Date,
): GenerationConfig {
  return {
    templateName: template.title ?? template.name,
    organizationName,
    organizationColor,
    ...certificatePage(template.width_px, template.height_px),
    issueDate: issueDate.toISOString(),
    fields: fields.map((field) => ({
      fieldKey: field.field_key,
      label: field.label,
      xPosition: Number(field.x_position),
      yPosition: Number(field.y_position),
      fontSize: field.font_size,
      fontColor: field.font_color,
      fontWeight: field.font_weight || "normal",
      textAlign: field.text_align as "left" | "center" | "right",
      verticalAlign: (field.vertical_align || "middle") as "top" | "middle" | "bottom" | "baseline",
      maxWidth: field.max_width ?? undefined,
      fitMode: field.fit_mode ?? "shrink_wrap",
      minFontSize: field.min_font_size ?? 8,
      maxLines: field.max_lines ?? (field.field_key === "recipient_name" ? 2 : 1),
    })),
    assets: {
      backgroundUrl: template.background_url,
      logoUrl: template.logo_url,
      signatureUrl: template.signature_url,
      sealUrl: template.seal_url,
      logoX: Number(template.logo_x),
      logoY: Number(template.logo_y),
      signatureX: Number(template.signature_x),
      signatureY: Number(template.signature_y),
      sealX: Number(template.seal_x),
      sealY: Number(template.seal_y),
      logoWidth: Number(template.logo_width),
      logoHeight: Number(template.logo_height),
      signatureWidth: Number(template.signature_width),
      signatureHeight: Number(template.signature_height),
      sealWidth: Number(template.seal_width),
      sealHeight: Number(template.seal_height),
    },
    displayToggles: {
      showQrCode: template.show_qr_code !== false,
      showCertificateId: template.show_certificate_id !== false,
      showOrgName: template.show_org_name !== false,
      qrCodeX: Number(template.qr_code_x),
      qrCodeY: Number(template.qr_code_y),
      qrSize: template.qr_size ?? undefined,
      certIdX: Number(template.cert_id_x),
      certIdY: Number(template.cert_id_y),
      orgNameX: Number(template.org_name_x),
      orgNameY: Number(template.org_name_y),
    },
  };
}
