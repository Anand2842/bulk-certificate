import { database } from "../_shared/razorpay.ts";

const statuses = ["sent", "delivered", "read", "failed"];
const blocked = [130403, 131050]; // the person blocked us, or stopped our messages in WhatsApp
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

type StatusEvent = { id: string; status: string; biz_opaque_callback_data?: string; errors?: { code: number; title?: string; error_data?: { details?: string } }[] };
type Change = { value?: { metadata?: { phone_number_id?: string }; statuses?: StatusEvent[]; messages?: { from: string; text?: { body?: string } }[] } };

async function validEvent(secret: string, signature: string | null, body: string) {
  const hex = signature?.match(/^sha256=([0-9a-f]{64})$/i)?.[1];
  if (!hex) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("HMAC", key, Uint8Array.from(hex.match(/../g)!, (byte) => Number.parseInt(byte, 16)), new TextEncoder().encode(body));
}

const asksToStop = (text = "") => /^(stop|unsubscribe|बंद)$/i.test(text.replace(/[\s\p{P}]+/gu, ""));

Deno.serve(async (request) => {
  const secret = Deno.env.get("WHATSAPP_APP_SECRET");
  const verifyToken = Deno.env.get("WHATSAPP_VERIFY_TOKEN");
  if (!secret || !verifyToken) return new Response(null, { status: 503 });

  // Meta checks the address once, when the webhook is added.
  if (request.method === "GET") {
    const query = new URL(request.url).searchParams;
    return query.get("hub.mode") === "subscribe" && query.get("hub.verify_token") === verifyToken
      ? new Response(query.get("hub.challenge")) : new Response(null, { status: 403 });
  }
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const body = await request.text();
  if (!await validEvent(secret, request.headers.get("X-Hub-Signature-256"), body)) return new Response(null, { status: 401 });

  try {
    const { entry = [] } = JSON.parse(body) as { entry?: { changes?: Change[] }[] };
    // The account may have other numbers. Only events for ours are used.
    const values = entry.flatMap(({ changes = [] }) => changes).flatMap(({ value }) =>
      value && value.metadata?.phone_number_id === Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") ? [value] : []);
    const events = values.flatMap((value) => value.statuses ?? []).filter(({ status }) => statuses.includes(status)).map((event) => {
      const problem = event.errors?.[0];
      return {
        id: uuid.test(event.biz_opaque_callback_data ?? "") ? event.biz_opaque_callback_data : null,
        provider_id: event.id, status: event.status, detail: problem ? problem.error_data?.details ?? problem.title : null,
        stop: problem ? blocked.includes(problem.code) : false,
      };
    });
    const stopped = values.flatMap((value) => value.messages ?? []).filter(({ text }) => asksToStop(text?.body)).map(({ from }) => `+${from}`);
    if (events.length || stopped.length) {
      const { error } = await database.rpc("record_whatsapp_events", { _events: events, _stopped: stopped });
      if (error) throw error;
    }
    return new Response(null, { status: 200 });
  } catch (error) {
    console.error("WhatsApp webhook processing failed", error);
    return new Response(null, { status: 500 });
  }
});
