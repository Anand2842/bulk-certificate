import { database } from "../_shared/razorpay.ts";
import { json, readableError, serveSignedIn } from "../_shared/http.ts";
import { certificateMessage, type QueuedEmail } from "./message.ts";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function provider(path: string, idempotencyKey: string, body: unknown) {
  return fetch(`https://api.resend.com/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`,
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
}

type Result = { id: string; provider_id?: string; detail?: string };

/** Sends one group. Returns false when sending should stop for now. */
async function sendGroup(groupId: string, items: QueuedEmail[], from: string, site: string) {
  const messages = items.map((item) => certificateMessage(item, from, site));
  const finish = async (results: Result[]) => {
    const { error } = await database.rpc("finish_certificate_emails", { _group_id: groupId, _results: results });
    if (error) throw error;
  };
  let response = await provider("emails/batch", groupId, messages);
  for (let attempt = 0; response.status === 429 && attempt < 3; attempt++) {
    await wait(1_000 * 2 ** attempt);
    response = await provider("emails/batch", groupId, messages);
  }
  if (response.ok) {
    const { data } = await response.json() as { data: { id: string }[] };
    if (data?.length !== items.length) throw new Error("Email provider returned an unexpected result");
    await finish(items.map((item, index) => ({ id: item.id, provider_id: data[index].id })));
    return true;
  }

  const problem = await response.json().catch(() => null) as { name?: string; message?: string } | null;
  console.error("Email group not accepted", response.status, problem?.name);
  if (response.status === 429) { // over the rate or daily limit: nothing was sent
    const { error } = await database.rpc("release_certificate_emails", { _group_id: groupId });
    if (error) throw error;
    return false;
  }
  if (response.status === 401 || response.status === 403) {
    await finish(items.map(({ id }) => ({ id, detail: "The sending address is not set up" })));
    return false;
  }
  if (response.status === 409 && problem?.name === "invalid_idempotent_request") {
    // An earlier attempt was accepted. Delivery events will correct these rows.
    await finish(items.map(({ id }) => ({ id, detail: "Sending was interrupted" })));
    return true;
  }
  if (response.status !== 400 && response.status !== 422) return false; // try this group again after its lease

  // One bad address fails a whole group, so send these one by one.
  const results: Result[] = [];
  for (const [index, item] of items.entries()) {
    await wait(150);
    const single = await provider("emails", item.id, messages[index]);
    const answer = await single.json().catch(() => null);
    if (single.ok) results.push({ id: item.id, provider_id: answer.id });
    else if (single.status === 400 || single.status === 422) results.push({ id: item.id, detail: answer?.message ?? "Address not accepted" });
    else break; // the rest keep their lease and are tried again
  }
  await finish(results);
  return results.length === items.length;
}

async function sendQueued(from: string, site: string) {
  const stopAt = Date.now() + 100_000;
  try {
    while (Date.now() < stopAt) {
      const { data, error } = await database.rpc("claim_certificate_emails");
      if (error) throw error;
      if (!data || !await sendGroup(data.group_id, data.emails, from, site)) return;
    }
  } catch (error) {
    console.error("Email sending stopped", error);
  }
}

serveSignedIn(async (input, caller) => {
  const from = Deno.env.get("EMAIL_FROM");
  const site = Deno.env.get("SITE_URL")?.replace(/\/+$/, "");
  if (!Deno.env.get("RESEND_API_KEY") || !from || !site) return json({ error: "Email is not set up yet." }, 503);

  let queued = null;
  if (input.action !== "continue") {
    const { data, error } = await caller.rpc("queue_certificate_emails", {
      _batch_id: input.batchId ?? null, _certificate_id: input.certificateId ?? null,
      _email: input.email ?? null, _reply_to: input.replyTo ?? null,
    });
    if (error) {
      const message = readableError(error);
      if (!message) console.error("Could not queue emails", error);
      return json({ error: message ?? "Could not send the emails. Try again." }, message ? 409 : 502);
    }
    queued = data;
  }
  // The answer returns now. Sending goes on in the background.
  (globalThis as unknown as { EdgeRuntime: { waitUntil(work: Promise<unknown>): void } }).EdgeRuntime.waitUntil(sendQueued(from, site));
  return json({ queued });
});
