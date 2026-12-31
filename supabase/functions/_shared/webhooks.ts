import { database } from "./razorpay.ts";
import { addZohoLead, type Lead } from "./zoho.ts";

type Delivery = { id: string; event: string; created_at: string; payload: Lead & Record<string, unknown>; url: string | null; secret: string | null; crm: Parameters<typeof addZohoLead>[0] | null };

const encoder = new TextEncoder();
async function sign(secret: string, text: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(text))), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Addresses inside a private network. A customer's webhook must not reach ours or anyone else's. */
export const isPrivate = (ip: string) =>
  /^(0|10|127|22[4-9]|23\d|24\d|25[0-5])\.|^169\.254\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|^198\.1[89]\./.test(ip)
  || /^(::1?$|f[cd]|fe[89ab]|ff|::ffff:|64:ff9b:)/i.test(ip);

async function checkAddress(host: string) {
  const found = (await Promise.all((["A", "AAAA"] as const).map((type) => Deno.resolveDns(host, type).catch(() => [])))).flat();
  if (!found.length) throw new Error("The address was not found");
  if (found.some(isPrivate)) throw new Error("This address is not allowed");
}

async function post(item: Delivery) {
  const body = JSON.stringify({ id: item.id, event: item.event, created_at: item.created_at, data: item.payload });
  const time = Math.floor(Date.now() / 1000);
  const headers = { "Content-Type": "application/json", "User-Agent": "Qertiva-Webhook/1", "Qertiva-Signature": `t=${time},v1=${await sign(item.secret!, `${time}.${body}`)}` };
  // WEBHOOK_MODE=test calls nobody. An address containing "fail" is refused, so both outcomes can be tried.
  if (Deno.env.get("WEBHOOK_MODE") === "test") {
    if (item.url!.includes("fail")) throw new Error("The address answered 500");
    const { error } = await database.from("test_messages").upsert({ id: `webhook-${item.id}`, channel: "webhook", recipient: item.url, payload: { headers, body: JSON.parse(body) } });
    if (error) throw error;
    return;
  }
  const url = new URL(item.url!);
  await checkAddress(url.hostname);
  const response = await fetch(url, { method: "POST", headers, body, redirect: "manual", signal: AbortSignal.timeout(10_000) });
  await response.body?.cancel();
  if (!response.ok) throw new Error(`The address answered ${response.status}`);
}

export async function sendWebhooks() {
  for (let round = 0; round < 10; round++) {
    const { data, error } = await database.rpc("claim_webhook_deliveries");
    if (error) { console.error("Could not read the webhook queue", error); return; }
    if (!data) return;
    await Promise.all((data as Delivery[]).map(async (item) => {
      let problem: string | null = null;
      try {
        if (item.crm) await addZohoLead(item.crm, item.id, item.payload);
        else if (item.url) await post(item);
        else problem = "Not connected any more";
      } catch (reason) {
        problem = reason instanceof Error ? reason.message : "Could not be sent";
      }
      const { error: saveError } = await database.rpc("finish_webhook_delivery", { _id: item.id, _delivered: !problem, _detail: problem ?? "Delivered" });
      if (saveError) console.error("Could not save a webhook result", saveError);
    }));
  }
}
