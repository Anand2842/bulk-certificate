import { supabase } from "@/integrations/supabase/client";
import { downloadPrintFile, PRINT_BUCKET, unwrap } from "./print-desk";
import { PRINT_BROWSER_BATCH_LIMIT } from "./print-limits";
import { extractPrintPage, printSampleRows, renderPrintPdf } from "./print-renderer";
import type { PrintIssuance, PrintOrder, PrintProof, PrintRecipient } from "./print-types";
import { verifyOrigin } from "./verify-link";

/** Press files are cleared 30 days after an order closes. A closed order is never updated again. */
export const pressFilesCleared = (order: PrintOrder) =>
  order.status === "closed" && Date.parse(order.updated_at) < Date.now() - 30 * 24 * 60 * 60 * 1000;

// Artwork and details are locked after release, so a cleared file can be drawn again exactly.
const draw = async (order: PrintOrder, rows: PrintRecipient[], settings = {}) =>
  renderPrintPdf(order, await downloadPrintFile(order.artwork_path), rows, verifyOrigin(), settings);

const stored = (path: string) => downloadPrintFile(path).catch(() => null);

export async function proofSample(order: PrintOrder, proof: PrintProof) {
  if (!proof.released_at) return downloadPrintFile(proof.sample_path);
  return await stored(proof.sample_path) ?? draw(order, printSampleRows(proof.print_rows), { proof: true });
}

export async function reprintPage(order: PrintOrder, entry: PrintIssuance) {
  const press = await stored(entry.press_path);
  return press ? extractPrintPage(press, entry.page_index) : draw(order, [entry]);
}

/** Hands over the stored press file, or draws it again in parts that a phone can hold in memory. */
export async function eachPressFile(
  order: PrintOrder, proof: PrintProof, onProgress: (done: number) => void,
  save: (file: Blob, rows: PrintRecipient[], range: string) => void | Promise<void>,
) {
  const press = await stored(proof.press_path!);
  if (press) return save(press, proof.print_rows, "");
  const total = proof.print_rows.length;
  for (let start = 0; start < total; start += PRINT_BROWSER_BATCH_LIMIT) {
    const rows = proof.print_rows.slice(start, start + PRINT_BROWSER_BATCH_LIMIT);
    const file = await draw(order, rows, { onProgress: (done: number) => onProgress(start + done) });
    await save(file, rows, rows.length === total ? "" : `-${start + 1}-${start + rows.length}`);
  }
}

/** The database decides which files are no longer needed, and refuses to delete any others. */
export async function clearUnneededPrintFiles(organizationId: string) {
  const paths = unwrap(await supabase.rpc("list_unneeded_print_files", { _organization_id: organizationId }));
  if (paths?.length) unwrap(await supabase.storage.from(PRINT_BUCKET).remove(paths));
}
