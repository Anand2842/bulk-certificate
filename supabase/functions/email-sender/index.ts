import { json, readableError, serveSignedIn } from "../_shared/http.ts";
import { mailSetup } from "../_shared/mail.ts";
import { database } from "../_shared/razorpay.ts";

type ProviderDomain = { id: string; name: string; status: string; records?: unknown[] };
const ourStatus = (status: string) => status === "verified" ? "verified" : status === "failed" || status === "temporary_failure" ? "failed" : "pending";

/** An issuer's own sending address: add the domain, check its DNS records, send a test. */
serveSignedIn(async (input, caller) => {
  const mail = mailSetup();
  if (!mail) return json({ error: "Email is not set up yet." }, 503);
  const organization = String(input.organizationId ?? "");
  const domain = String(input.domain ?? "").trim().toLowerCase();
  const localPart = String(input.localPart ?? "").trim().toLowerCase();
  // mail.institute.in is a separate subdomain. institute.in and institute.co.in are not.
  const dedicated = input.action === "add" && domain.split(".").length > (/\.(co|ac|org|net|edu|gov)\.[a-z]{2}$/.test(domain) ? 3 : 2);
  const { error: refused } = await caller.rpc("require_email_sender", { _organization_id: organization, _dedicated: dedicated });
  if (refused) return json({ error: readableError(refused) ?? "Could not check this workspace. Try again." }, 403);

  const provider = async (path: string, options?: { body?: unknown; method?: string; key?: string }) => {
    const response = await mail.send(path, options);
    const answer = await response.json().catch(() => null);
    if (!response.ok) { console.error("Email provider refused", path.split("/")[0], response.status, answer?.name); return null; }
    return answer;
  };
  const save = async (found: ProviderDomain, local: string, records: unknown[], tested = false) => {
    const { error } = await database.rpc("save_email_sender", { _organization_id: organization, _domain: found.name, _local_part: local,
      _provider_id: found.id, _status: ourStatus(found.status), _records: records, _tested: tested });
    return error ? json({ error: readableError(error) ?? "Could not save this address. Try again." }, 409)
      : json({ domain: found.name, localPart: local, status: ourStatus(found.status), records });
  };

  const { data: saved, error } = await database.rpc("find_email_sender", { _organization_id: organization, _domain: domain });
  if (error) return json({ error: "Could not check this address. Try again." }, 502);

  if (input.action === "add") {
    if (!/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(domain) || !/^[a-z0-9][a-z0-9._-]{0,62}$/.test(localPart)) return json({ error: "Enter an address such as certificates@yourinstitute.in." }, 400);
    if (saved && saved.organization_id !== organization) return json({ error: "Another organisation already uses this domain. Contact support." }, 409);
    if (saved?.domain === domain) return save({ id: saved.provider_id, name: domain, status: saved.status }, localPart, saved.records);
    const added = await provider("domains", { body: { name: domain } }) as ProviderDomain | null;
    return added ? save(added, localPart, added.records ?? []) : json({ error: "This domain could not be added. Check its spelling." }, 502);
  }
  if (!saved || saved.organization_id !== organization) return json({ error: "Add a sending address first." }, 404);
  if (input.action === "check") {
    await provider(`domains/${saved.provider_id}/verify`);
    const found = await provider(`domains/${saved.provider_id}`, { method: "GET" }) as ProviderDomain | null;
    return found ? save({ ...found, name: saved.domain }, saved.local_part, found.records?.length ? found.records : saved.records) : json({ error: "The records could not be checked. Try again." }, 502);
  }
  if (input.action === "test") {
    if (saved.status !== "verified") return json({ error: "Verify the domain before sending a test." }, 409);
    const { data: { user } } = await caller.auth.getUser(); // only ever to the person asking
    if (!user?.email) return json({ error: "Your account has no email address." }, 409);
    const sent = await provider("emails", { body: { from: `"Test" <${saved.local_part}@${saved.domain}>`, to: [user.email], subject: "Your sending address works",
      text: `This test came from ${saved.local_part}@${saved.domain}. Your certificate emails will now come from this address.` } });
    return sent ? save({ id: saved.provider_id, name: saved.domain, status: saved.status }, saved.local_part, saved.records, true) : json({ error: "The test could not be sent. Try again." }, 502);
  }
  return json({ error: "Invalid request." }, 400);
});
