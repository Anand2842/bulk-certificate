import type { Mailer, mailSetup } from "./mail.ts";
import { database } from "./razorpay.ts";

export type ProviderDomain = { id: string; name: string; status: string; records?: unknown[] };

/** Only "verified" is ever sent from. */
export const senderStatus = (status: string) => status === "verified" ? "verified" : status === "failed" || status === "temporary_failure" ? "failed" : "pending";

export async function askProvider(send: Mailer, path: string, options?: Parameters<Mailer>[1]) {
  const response = await send(path, options);
  const answer = await response.json().catch(() => null);
  if (!response.ok) { console.error("Email provider refused", path.split("/")[0], response.status, answer?.name); return null; }
  return answer;
}

/** Asks for the DNS records to be looked up again, then reads the answer. A working address is only read. */
export async function checkDomain(send: Mailer, id: string, verified: boolean): Promise<ProviderDomain | null> {
  if (!verified) await askProvider(send, `domains/${id}/verify`);
  return askProvider(send, `domains/${id}`, { method: "GET" });
}

/** Looks again at the addresses that are due, so an institute does not have to come back and press a button. */
export async function recheckSenders({ send }: NonNullable<ReturnType<typeof mailSetup>>) {
  const { data, error } = await database.rpc("claim_email_senders");
  if (error) return console.error("Could not read the sending addresses", error);
  for (const sender of data ?? []) {
    try {
      const found = await checkDomain(send, sender.provider_id, sender.status === "verified");
      if (!found) continue; // the provider did not answer, so nothing is known
      const { error: failure } = await database.rpc("update_email_sender", { _domain: sender.domain, _status: senderStatus(found.status), ...(found.records?.length ? { _records: found.records } : {}) });
      if (failure) throw failure;
    } catch (failure) {
      console.error("Could not check a sending address", failure);
    }
  }
}
