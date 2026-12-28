import { database } from "../_shared/razorpay.ts";
import { json, readableError, serveSignedIn } from "../_shared/http.ts";

type QueuedMessage = { id: string; phone: string; recipient_name: string; recipient_token: string; code: string; org_name: string };
type Result = { id: string; status: "sent" | "failed" | "unconfirmed" | "queued"; provider_id?: string; detail?: string };

// Meta's error codes: https://developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes
const tryLater = [4, 80007, 130429, 131048, 131056]; // over a rate or sending limit
const setupProblem = [3, 10, 190, 368, 131031, 131042, 132000, 132001, 132007, 132012, 132015, 132016]; // token, account, payment or template

const oneLine = (value: string, length: number) => value.replace(/[\p{Cc}\s]+/gu, " ").trim().slice(0, length);

/** Sends the approved template. WhatsApp has no idempotency key, so an unclear answer is never retried. */
async function sendMessage(item: QueuedMessage): Promise<Result & { stop?: boolean }> {
  let response: Response;
  let answer;
  try {
    response = await fetch(`https://graph.facebook.com/v26.0/${Deno.env.get("WHATSAPP_PHONE_NUMBER_ID")}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${Deno.env.get("WHATSAPP_ACCESS_TOKEN")}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: item.phone,
        type: "template",
        biz_opaque_callback_data: item.id, // comes back with every delivery event
        template: {
          name: Deno.env.get("WHATSAPP_TEMPLATE"),
          language: { code: "en" },
          components: [
            { type: "body", parameters: [oneLine(item.recipient_name, 180), oneLine(item.org_name, 80), item.code].map((text) => ({ type: "text", text })) },
            { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: item.recipient_token }] },
          ],
        },
      }),
      signal: AbortSignal.timeout(30_000),
    });
    answer = await response.json();
  } catch {
    return { id: item.id, status: "unconfirmed", detail: "WhatsApp did not answer" };
  }
  if (response.ok && answer?.messages?.[0]?.id) return { id: item.id, status: "sent", provider_id: answer.messages[0].id };
  const code = answer?.error?.code;
  if (typeof code !== "number") return { id: item.id, status: "unconfirmed", detail: "WhatsApp gave an unclear answer" };
  console.error("WhatsApp message not accepted", response.status, code);
  if (tryLater.includes(code)) return { id: item.id, status: "queued", stop: true };
  if (setupProblem.includes(code)) return { id: item.id, status: "failed", detail: "WhatsApp sending is not set up correctly", stop: true };
  return { id: item.id, status: "failed", detail: answer.error.error_data?.details ?? answer.error.message };
}

async function sendQueued() {
  const stopAt = Date.now() + 100_000;
  try {
    while (Date.now() < stopAt) {
      const { data, error } = await database.rpc("claim_certificate_whatsapp");
      if (error) throw error;
      if (!data) return;
      const results = await Promise.all((data.messages as QueuedMessage[]).map(sendMessage));
      const { error: failure } = await database.rpc("finish_certificate_whatsapp", {
        _group_id: data.group_id, _results: results.map(({ stop: _stop, ...result }) => result),
      });
      if (failure) throw failure;
      if (results.some(({ stop }) => stop)) return;
    }
  } catch (error) {
    console.error("WhatsApp sending stopped", error);
  }
}

serveSignedIn(async (input, caller) => {
  if (!["WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_TEMPLATE"].every((name) => Deno.env.get(name))) {
    return json({ error: "WhatsApp is not set up yet." }, 503);
  }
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
  (globalThis as unknown as { EdgeRuntime: { waitUntil(work: Promise<unknown>): void } }).EdgeRuntime.waitUntil(sendQueued());
  return json({ queued });
});
