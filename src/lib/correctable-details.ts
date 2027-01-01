import { normalizeSpreadsheetLabel } from "./certificate-issuance";
import { sanitizeText } from "./certificate-layout";

type Design = { fields?: { fieldKey: string; label: string }[] };

/** What an issuer can correct besides the name, with the words the design uses. Copies of the name are left out: they follow it. */
export function correctableDetails(name: string, data: unknown, design?: unknown) {
  const fields = (design as Design | null | undefined)?.fields ?? [];
  return Object.entries((data ?? {}) as Record<string, unknown>)
    .filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== name)
    .map(([key, value]) => {
      const field = fields.find(({ fieldKey, label }) => !label.includes("{{") && normalizeSpreadsheetLabel(fieldKey) === normalizeSpreadsheetLabel(key));
      return { key, value, label: field?.label || key.replace(/_/g, " ") };
    });
}

/** As the spreadsheet import cleans them. A detail that was empty and stays empty is not sent. */
export const cleanDetails = (details: Record<string, string>) =>
  Object.fromEntries(Object.entries(details).map(([key, value]) => [key, sanitizeText(value).trim()]).filter(([, value]) => value));
