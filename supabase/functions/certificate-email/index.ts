import { json, readableError, serveSignedIn } from "../_shared/http.ts";
import { mailSetup } from "../_shared/mail.ts";
import { inBackground, recipientQueue, sendQueued } from "../_shared/send-queue.ts";

serveSignedIn(async (input, caller) => {
  const mail = mailSetup();
  if (!mail) return json({ error: "Email is not set up yet." }, 503);

  let queued = null;
  if (input.action !== "continue") {
    const { data, error } = await caller.rpc("queue_certificate_emails", {
      _batch_id: input.batchId ?? null, _certificate_id: input.certificateId ?? null,
      _email: input.email ?? null, _reply_to: input.replyTo ?? null,
      ...(input.sendAt ? { _send_at: input.sendAt } : {}), ...(input.cc ? { _cc: input.cc } : {}),
    });
    if (error) {
      const message = readableError(error);
      if (!message) console.error("Could not queue emails", error);
      return json({ error: message ?? "Could not send the emails. Try again." }, message ? 409 : 502);
    }
    queued = data;
  }
  // The answer returns now. Sending goes on in the background.
  inBackground(sendQueued(recipientQueue, mail));
  return json({ queued });
});
