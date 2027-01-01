import { certificateMessage, type QueuedEmail } from "../certificate-email/message.ts";
import { issuerMessage, type IssuerEmail } from "./issuer-message.ts";
import type { mailSetup } from "./mail.ts";
import { database } from "./razorpay.ts";
import { siteUrl } from "./site.ts";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Mail = NonNullable<ReturnType<typeof mailSetup>>;
type Item = { id: string; sender?: string | null };
type Queue = { name: string; message: (item: Item, from: string, site: string) => unknown };
type Result = { id: string; provider_id?: string; detail?: string };

/** Sends one group. Returns false when sending should stop for now. */
async function sendGroup(queue: Queue, groupId: string, items: Item[], mail: Mail) {
  const { send } = mail;
  const messages = items.map((item) => queue.message(item, mail.from, siteUrl()));
  const finish = async (results: Result[]) => {
    const { error } = await database.rpc(`finish_${queue.name}`, { _group_id: groupId, _results: results });
    if (error) throw error;
  };
  let response = await send("emails/batch", { key: groupId, body: messages });
  for (let attempt = 0; response.status === 429 && attempt < 3; attempt++) {
    await wait(1_000 * 2 ** attempt);
    response = await send("emails/batch", { key: groupId, body: messages });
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
    const { error } = await database.rpc(`release_${queue.name}`, { _group_id: groupId });
    if (error) throw error;
    return false;
  }
  // One issuer's own domain can stop working. That must not stop its own emails, or the other issuers' in the group.
  const ownSender = items.some(({ sender }) => sender);
  if (response.status === 401 || (response.status === 403 && !ownSender)) {
    await finish(items.map(({ id }) => ({ id, detail: "The sending address is not set up" })));
    return false;
  }
  if (response.status === 409 && problem?.name === "invalid_idempotent_request") {
    // An earlier attempt was accepted. Delivery events will correct these rows.
    await finish(items.map(({ id }) => ({ id, detail: "Sending was interrupted" })));
    return true;
  }
  if (![400, 403, 422].includes(response.status)) return false; // try this group again after its lease

  // One bad address fails a whole group, so send these one by one.
  const results: Result[] = [];
  const stopped = new Set<string>();
  for (const [index, item] of items.entries()) {
    await wait(150);
    let single: Response | undefined;
    if (!item.sender || !stopped.has(item.sender)) single = await send("emails", { key: item.id, body: messages[index] });
    if (item.sender && (!single || single.status === 403)) {
      // The address is no longer verified. It is not used again until it is, and this email goes from ours.
      if (!stopped.has(item.sender)) {
        stopped.add(item.sender);
        const { error } = await database.rpc("update_email_sender", { _domain: item.sender.split("@")[1], _status: "failed" });
        if (error) throw error;
      }
      single = await send("emails", { key: `${item.id}-ours`, body: queue.message({ ...item, sender: null }, mail.from, siteUrl()) });
    }
    if (!single) break;
    const answer = await single.json().catch(() => null);
    if (single.ok) results.push({ id: item.id, provider_id: answer.id });
    else if (single.status === 400 || single.status === 422) results.push({ id: item.id, detail: answer?.message ?? "Address not accepted" });
    else break; // the rest keep their lease and are tried again
  }
  await finish(results);
  return results.length === items.length;
}

export async function sendQueued(queue: Queue, mail: Mail) {
  const stopAt = Date.now() + 100_000;
  try {
    while (Date.now() < stopAt) {
      const { data, error } = await database.rpc(`claim_${queue.name}`);
      if (error) throw error;
      if (!data || !await sendGroup(queue, data.group_id, data.emails, mail)) return;
    }
  } catch (error) {
    console.error("Email sending stopped", error);
  }
}

const api = () => Deno.env.get("SUPABASE_URL") ?? "";
/** The two queues. The database functions are named after them: claim_, finish_ and release_. */
export const recipientQueue: Queue = {
  name: "certificate_emails",
  message: (item, from, site) => certificateMessage(item as QueuedEmail, from, site, api()),
};
export const issuerQueue: Queue = { name: "issuer_emails", message: (item, from, site) => issuerMessage(item as unknown as IssuerEmail, from, site, api()) };

/** Answers now and goes on working. */
export const inBackground = (work: Promise<unknown>) =>
  (globalThis as unknown as { EdgeRuntime: { waitUntil(work: Promise<unknown>): void } }).EdgeRuntime.waitUntil(work);
