import { mailSetup } from "../_shared/mail.ts";
import { database } from "../_shared/razorpay.ts";
import { inBackground, issuerQueue, recipientQueue, sendQueued } from "../_shared/send-queue.ts";
import { sendQueuedWhatsApp, whatsAppReady } from "../_shared/whatsapp.ts";
import { recheckSenders } from "../_shared/senders.ts";
import { sendWebhooks } from "../_shared/webhooks.ts";

/** What can fall due. Each function decides for itself what to do and does nothing twice. */
const work = ["run_end_dates", "queue_recipient_reminders", "queue_batch_copies", "queue_reports", "run_alerts", "clear_old_scan_details", "clear_old_leads"];

// Called every minute by a schedule that sends SCHEDULE_SECRET. See BLOCKERS.md.
Deno.serve(async (request) => {
  const secret = Deno.env.get("SCHEDULE_SECRET");
  if (!secret) return new Response(null, { status: 503 });
  if (request.method !== "POST" || request.headers.get("Authorization") !== `Bearer ${secret}`) return new Response(null, { status: 401 });

  const done: Record<string, number | string> = {};
  for (const name of work) {
    const { data, error } = await database.rpc(name);
    if (error) console.error("Scheduled work failed", name, error);
    done[name] = error ? "failed" : data; // one failure does not stop the rest
  }
  const mail = mailSetup();
  inBackground(Promise.all([sendWebhooks(), ...(whatsAppReady() ? [sendQueuedWhatsApp()] : []), ...(mail ? [recheckSenders(mail), sendQueued(issuerQueue, mail), sendQueued(recipientQueue, mail)] : [])]));
  return Response.json(done);
});
