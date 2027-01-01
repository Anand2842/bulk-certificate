import { supabase } from "@/integrations/supabase/client";
import { callFunction } from "./edge-function";

/** Turned on once the email provider and sending domain are set up. */
export const certificateEmailEnabled = import.meta.env.VITE_CERTIFICATE_EMAIL_ENABLED === "true";

export interface QueuedEmails {
  queued: number;
  already: number;
  missing: number;
  invalid: number;
  suppressed: number;
  inactive: number;
}

type SendRequest = { batchId: string; replyTo?: string; sendAt?: string } | { certificateId: string; email?: string; replyTo?: string; cc?: string } | { action: "continue" };

export async function sendCertificateEmails(request: SendRequest) {
  const { queued } = await callFunction<{ queued: QueuedEmails | null }>("certificate-email", { ...request }, "Could not send the emails. Try again.");
  return queued;
}

/** What happened to a request for one certificate, in words. Null when its email was queued. */
export function notSentReason(result: QueuedEmails | null) {
  if (!result || result.queued) return null;
  if (result.already) return "This certificate was emailed recently. You can send it up to three times a day.";
  if (result.suppressed) return "This address bounced, reported spam or asked for no more emails.";
  if (result.missing) return "Add an email address first.";
  if (result.invalid) return "Check the address and the recipient's name. A name cannot contain a web address.";
  return "Only valid certificates can be emailed.";
}

export const emailStatusLabel: Record<string, string> = {
  queued: "Waiting",
  sending: "Sending",
  sent: "Sent",
  delayed: "Delayed",
  delivered: "Delivered",
  failed: "Not sent",
  bounced: "Bounced",
  suppressed: "Blocked",
  complained: "Reported as spam",
};
export const problemStatuses = ["failed", "bounced", "suppressed", "complained"];

export interface EmailReport {
  sent: number; delivered: number; bounced: number; complained: number; opened?: number; clicked?: number; // Growth and above
  unwritten: number; blocked: number;
  scheduled: number; scheduled_for: string | null; reminders: number; suspended: boolean;
}

export async function loadBatchEmails(batchId: string) {
  const [status, report] = await Promise.all([supabase.rpc("get_batch_email_status", { _batch_id: batchId }), supabase.rpc("get_batch_email_report", { _batch_id: batchId })]);
  if (status.error || report.error) throw status.error ?? report.error;
  if (!status.data || !report.data) throw new Error("Batch unavailable.");
  return { ...(status.data as unknown as { with_address: number; statuses: Record<string, number> }), report: report.data as unknown as EmailReport };
}
