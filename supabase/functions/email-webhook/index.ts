import { database } from "../_shared/razorpay.ts";

const statuses: Record<string, string> = {
  "email.sent": "sent",
  "email.delivery_delayed": "delayed",
  "email.failed": "failed",
  "email.delivered": "delivered",
  "email.bounced": "bounced",
  "email.suppressed": "suppressed",
  "email.complained": "complained",
};

const activities: Record<string, string> = { "email.opened": "opened", "email.clicked": "clicked" };

const fromBase64 = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));

async function validEvent(secret: string, headers: Headers, body: string) {
  const id = headers.get("svix-id");
  const timestamp = headers.get("svix-timestamp");
  if (!id || !timestamp || !(Math.abs(Date.now() / 1000 - Number(timestamp)) < 300)) return false;
  const key = await crypto.subtle.importKey("raw", fromBase64(secret.replace(/^whsec_/, "")), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const signed = new TextEncoder().encode(`${id}.${timestamp}.${body}`);
  for (const signature of (headers.get("svix-signature") ?? "").split(" ")) {
    const [version, value] = signature.split(",");
    try {
      if (version === "v1" && value && await crypto.subtle.verify("HMAC", key, fromBase64(value), signed)) return true;
    } catch { /* not base64 */ }
  }
  return false;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const secret = Deno.env.get("RESEND_WEBHOOK_SECRET");
  if (!secret) return new Response(null, { status: 503 });
  const body = await request.text();
  if (!await validEvent(secret, request.headers, body)) return new Response(null, { status: 401 });
  try {
    const { type, data } = JSON.parse(body);
    const id = data?.tags?.certificate_email ?? data?.tags?.issuer_email;
    // The email account may also send for other products. Their events carry no tag of ours.
    if (!(statuses[type] || activities[type]) || !/^[0-9a-f-]{36}$/i.test(id ?? "")) return new Response(null, { status: 204 });
    const { error } = activities[type] ? await database.rpc("record_email_activity", { _id: id, _activity: activities[type] }) : await database.rpc("record_email_event", {
      _id: id, _provider_id: data.email_id, _status: statuses[type],
      _detail: data.bounce?.message ?? data.failed?.reason ?? data.suppressed?.message ?? null,
      _suppress: type === "email.complained" || (type === "email.bounced" && data.bounce?.type === "Permanent"),
      // Each event is about one address. It can be the copy, not the recipient.
      _to: [data.to].flat().length === 1 ? [data.to].flat()[0] ?? null : null,
    });
    if (error) throw error;
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Email webhook processing failed", error);
    return new Response(null, { status: 500 });
  }
});
