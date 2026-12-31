import Papa from "papaparse";
import { supabase } from "@/integrations/supabase/client";
import { saveCertificateFile } from "./certificate-download";
import { longDate } from "./verdict";
import { certificateShareLink, verifyOrigin } from "./verify-link";

const PAGE = 500;
const columns = `id, recipient_name, recipient_email, recipient_phone, serial_number, status, issued_at, valid_until,
  verification_token, recipient_data, certificate_batches(name)` as const;

async function recordsAfter(organizationId: string, lastId: string | undefined, batchId?: string) {
  let query = supabase.from("certificates").select(columns).eq("organization_id", organizationId).neq("status", "draft");
  if (batchId) query = query.eq("batch_id", batchId);
  if (lastId) query = query.gt("id", lastId);
  const { data, error } = await query.order("id").limit(PAGE);
  if (error) throw error;
  return data;
}

/** Saves every issued certificate in the workspace, or in one batch, as one spreadsheet, oldest first. Returns how many. */
export async function saveAllRecords(organizationId: string, batch?: { id: string; name: string }) {
  const records: Awaited<ReturnType<typeof recordsAfter>> = [];
  for (;;) {
    const page = await recordsAfter(organizationId, records[records.length - 1]?.id, batch?.id);
    records.push(...page);
    if (page.length < PAGE) break;
  }
  records.sort((a, b) => Date.parse(a.issued_at) - Date.parse(b.issued_at));
  const details = records.map(({ recipient_data }) => (recipient_data ?? {}) as Record<string, unknown>);
  const extra = [...new Set(details.flatMap(Object.keys))];
  const rows = records.map((record, index) => [
    record.recipient_name, record.recipient_email, record.recipient_phone, record.certificate_batches?.name, record.serial_number,
    record.status === "active" && record.valid_until && Date.parse(record.valid_until) <= Date.now() ? "ended" : record.status,
    longDate(record.issued_at), record.valid_until && longDate(record.valid_until),
    certificateShareLink(verifyOrigin(), record.verification_token), ...extra.map((key) => details[index][key]),
  ]);
  // Names and details come from uploads, so formulas are escaped before a spreadsheet opens the file.
  const csv = Papa.unparse([["Name", "Email", "Phone", "Batch", "Certificate number", "Status", "Issued on", "Valid until", "Verification link", ...extra], ...rows],
    { escapeFormulae: true });
  saveCertificateFile(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }), batch ? `${batch.name.replace(/\s+/g, "_")}_records.csv` : "certificate-records.csv");
  return records.length;
}
