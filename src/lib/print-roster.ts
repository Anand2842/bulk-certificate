import type { Attendee } from "./print-types";

const headings = {
  id: ["attendee_id", "recipient_id", "registration_id", "participant_id", "id", "serial", "roll_number"],
  name: ["recipient_name", "attendee_name", "full_name", "name", "participant_name"],
  email: ["recipient_email", "attendee_email", "email", "email_address"],
};
export const matchPrintColumn = (columns: string[], field: keyof typeof headings) =>
  columns.find((column) => headings[field].includes(column.toLowerCase().replace(/[^a-z0-9]+/g, "_"))) ?? "";

export function validatePrintRoster(
  rows: Record<string, string>[],
  columns: { id: string; name: string; email: string },
) {
  const issues: { row: number; message: string }[] = [];
  const attendees: Attendee[] = [];
  const ids = new Set<string>();
  rows.forEach((row, index) => {
    const id = row[columns.id]?.trim() ?? "";
    const name = row[columns.name]?.trim() ?? "";
    const email = row[columns.email]?.trim() ?? "";
    const invalidText = /[\p{Cc}]/u;
    const messages = [];
    if (!id || id.length > 120 || invalidText.test(id)) messages.push("Missing or invalid attendee ID");
    if (!name || name.length > 180 || invalidText.test(name)) messages.push("Missing or invalid name");
    if (id && ids.has(id)) messages.push("Duplicate attendee ID");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) messages.push("Invalid email");
    if (id) ids.add(id);
    if (messages.length) issues.push({ row: index + 1, message: messages.join(", ") });
    else attendees.push({ attendee_id: id, recipient_name: name });
  });
  return { attendees, issues };
}

