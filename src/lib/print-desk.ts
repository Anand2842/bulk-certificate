import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { errorMessage } from "./utils";
import type { Attendee, OrganizerProof, OrganizerUpload, PrintDetails, PrintGeneration, PrintOrderView, PrintPressExport, PrintSummary } from "./print-types";

export const PRINT_BUCKET = "print-desk";
export const PROOF_LINK_SECONDS = 3 * 24 * 60 * 60;
export const isUuid = (value?: string) => !!value && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value);
const storage = supabase.storage.from(PRINT_BUCKET);

export function unwrap<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(errorMessage(result.error, "Print Desk could not finish this action."));
  return result.data;
}

export function asJson(data: object): Json {
  return data as Json;
}

export async function loadPrintOrders(organizationId: string) {
  return unwrap(await supabase.rpc("list_print_orders", { _organization_id: organizationId })) as unknown as PrintSummary[];
}

export async function loadPrintOrder(id: string) {
  const data = unwrap(await supabase.rpc("get_print_order", { _id: id }));
  if (!data) throw new Error("Print order unavailable.");
  return data as unknown as PrintOrderView;
}

export async function loadPrintGeneration(id: string) {
  return unwrap(await supabase.rpc("get_print_generation", { _id: id })) as unknown as PrintGeneration | null;
}

export async function loadPrintPressExport(proofId: string) {
  return unwrap(await supabase.rpc("get_print_press_export", { _proof_id: proofId })) as unknown as PrintPressExport | null;
}

export async function queuePrintPressExport(orderId: string, proofId: string, profilePath: string, profileName: string) {
  return unwrap(await supabase.rpc("queue_print_press_export", {
    _id: orderId, _proof_id: proofId, _profile_path: profilePath, _profile_name: profileName,
  }));
}

export async function savePrintOrder(id: string, org: string, revision: number, details: PrintDetails) {
  return unwrap(await supabase.rpc("save_print_order", {
    _id: id, _organization_id: org, _revision: revision, _details: asJson(details),
  }));
}

export async function saveRoster(id: string, revision: number, attendees: Attendee[], merge: boolean, uploadToken?: string) {
  unwrap(await supabase.rpc("save_print_roster", {
    _id: id, _revision: revision, _rows: asJson(attendees), _merge: merge, _upload_token: uploadToken,
  }));
}

export async function loadOrganizerUpload(id: string, token: string) {
  return unwrap(await supabase.rpc("get_print_upload", { _id: id, _token: token })) as unknown as OrganizerUpload | null;
}

export async function loadOrganizerProof(token: string) {
  return unwrap(await supabase.rpc("get_print_proof", { _token: token })) as unknown as OrganizerProof | null;
}

export function printAssetPath(order: { organization_id: string; id: string }, folder: "artwork" | "proof" | "press" | "icc", extension: string) {
  return [order.organization_id, order.id, folder, crypto.randomUUID() + "." + extension].join("/");
}

export async function uploadPrintFile(path: string, file: Blob) {
  unwrap(await storage.upload(path, file, { contentType: file.type, cacheControl: "0" }));
}

export async function downloadPrintFile(path: string) {
  const file = unwrap(await storage.download(path));
  if (!file) throw new Error("Print file unavailable.");
  return file;
}

export async function createProofSignature(path: string) {
  const signed = unwrap(await storage.createSignedUrl(path, PROOF_LINK_SECONDS + 600));
  const signature = signed && new URL(signed.signedUrl).searchParams.get("token");
  if (!signature) throw new Error("Could not create a proof link.");
  return signature;
}

export function proofSampleUrl(proof: OrganizerProof) {
  const encodedPath = proof.sample_path.split("/").map(encodeURIComponent).join("/");
  const origin = import.meta.env.VITE_SUPABASE_URL.replace(/\/$/, "");
  return origin + "/storage/v1/object/sign/" + PRINT_BUCKET + "/" + encodedPath
    + "?token=" + encodeURIComponent(proof.sample_signature);
}

