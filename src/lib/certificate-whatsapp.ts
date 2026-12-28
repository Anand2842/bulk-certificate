import { supabase } from "@/integrations/supabase/client";
import { callFunction } from "./edge-function";

/** Turned on once the WhatsApp account, number and message template are approved. */
export const certificateWhatsAppEnabled = import.meta.env.VITE_CERTIFICATE_WHATSAPP_ENABLED === "true";

export interface QueuedWhatsApp {
  queued: number;
  already: number;
  missing: number;
  invalid: number;
  stopped: number;
  inactive: number;
}

type SendRequest = { batchId: string; consent: boolean } | { certificateId: string; phone: string; consent: boolean } | { action: "continue" };

export async function sendCertificateWhatsApp(request: SendRequest) {
  const { queued } = await callFunction<{ queued: QueuedWhatsApp | null }>("certificate-whatsapp", { ...request }, "Could not send the messages. Try again.");
  return queued;
}

/** What happened to a request for one certificate, in words. Null when its message was queued. */
export function whatsAppNotSentReason(result: QueuedWhatsApp | null) {
  if (!result || result.queued) return null;
  if (result.already) return "This certificate was messaged recently. You can send it up to three times a day.";
  if (result.stopped) return "This person asked not to be messaged on WhatsApp.";
  if (result.missing) return "Add a mobile number first.";
  if (result.invalid) return "Check the number and the recipient's name. A name cannot contain a web address.";
  return "Only valid certificates can be sent.";
}

export const whatsAppStatusLabel: Record<string, string> = {
  queued: "Waiting",
  sending: "Sending",
  unconfirmed: "Not confirmed",
  sent: "Sent",
  delivered: "Delivered",
  read: "Read",
  failed: "Not sent",
};
export const whatsAppProblems = ["failed", "unconfirmed"];

export async function loadBatchWhatsApp(batchId: string) {
  const { data, error } = await supabase.rpc("get_batch_whatsapp_status", { _batch_id: batchId });
  if (error) throw error;
  if (!data) throw new Error("Batch unavailable.");
  return data as unknown as { with_number: number; statuses: Record<string, number> };
}
