import { json, readableError, serveSignedIn } from "../_shared/http.ts";
import { inBackground } from "../_shared/send-queue.ts";
import { sendQueuedWhatsApp, whatsAppReady } from "../_shared/whatsapp.ts";

serveSignedIn(async (input, caller) => {
  if (!whatsAppReady()) return json({ error: "WhatsApp is not set up yet." }, 503);
  let queued = null;
  if (input.action !== "continue") {
    const { data, error } = await caller.rpc("queue_certificate_whatsapp", {
      _batch_id: input.batchId ?? null, _certificate_id: input.certificateId ?? null,
      _phone: input.phone ?? null, _consent: input.consent === true,
    });
    if (error) {
      const message = readableError(error);
      if (!message) console.error("Could not queue WhatsApp messages", error);
      return json({ error: message ?? "Could not send the messages. Try again." }, message ? 409 : 502);
    }
    queued = data;
  }
  // The answer returns now. Sending goes on in the background.
  inBackground(sendQueuedWhatsApp());
  return json({ queued });
});
