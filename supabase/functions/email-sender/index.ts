import { json, readableError, serveSignedIn } from "../_shared/http.ts";
import { mailSetup } from "../_shared/mail.ts";
import { database } from "../_shared/razorpay.ts";
import { askProvider, checkDomain, senderStatus, type ProviderDomain } from "../_shared/senders.ts";

/** mail.institute.in is a subdomain. institute.in and institute.co.in are not. */
const isSubdomain = (domain: string) => domain.split(".").length > (/\.(co|ac|org|net|edu|gov|res|gen|firm|ind)\.[a-z]{2}$/.test(domain) ? 3 : 2);

/** An issuer's own sending address: add the subdomain, check its DNS records, send a test. */
serveSignedIn(async (input, caller) => {
  const mail = mailSetup();
  if (!mail) return json({ error: "Email is not set up yet." }, 503);
  const organization = String(input.organizationId ?? "");
  const domain = String(input.domain ?? "").trim().toLowerCase();
  const localPart = String(input.localPart ?? "").trim().toLowerCase();
  const { error: refused } = await caller.rpc("require_email_sender", { _organization_id: organization });
  if (refused) return json({ error: readableError(refused) ?? "Could not check this workspace. Try again." }, 403);

  const save = async (found: ProviderDomain, local: string, records: unknown[], tested = false) => {
    const { error } = await database.rpc("save_email_sender", { _organization_id: organization, _domain: found.name, _local_part: local,
      _provider_id: found.id, _status: senderStatus(found.status), _records: records, _tested: tested });
    return error ? json({ error: readableError(error) ?? "Could not save this address. Try again." }, 409)
      : json({ domain: found.name, localPart: local, status: senderStatus(found.status), records });
  };

  const { data: saved, error } = await database.rpc("find_email_sender", { _organization_id: organization, _domain: domain });
  if (error) return json({ error: "Could not check this address. Try again." }, 502);

  if (input.action === "add") {
    if (!/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(domain) || !/^[a-z0-9][a-z0-9._-]{0,62}$/.test(localPart)) return json({ error: "Enter an address such as certificates@mail.yourinstitute.in." }, 400);
    // If people report certificate emails as spam, the subdomain's name suffers, not the one the office writes from.
    if (!isSubdomain(domain)) return json({ error: `Use a subdomain, such as ${localPart}@mail.${domain}. It keeps your office email separate from certificate emails.` }, 400);
    if (saved && saved.organization_id !== organization) return json({ error: "Another organisation already uses this domain. Contact support." }, 409);
    if (saved?.domain === domain) return save({ id: saved.provider_id, name: domain, status: saved.status }, localPart, saved.records);
    const added = await askProvider(mail.send, "domains", { body: { name: domain } }) as ProviderDomain | null;
    return added ? save(added, localPart, added.records ?? []) : json({ error: "This domain could not be added. Check its spelling." }, 502);
  }
  if (!saved || saved.organization_id !== organization) return json({ error: "Add a sending address first." }, 404);
  if (input.action === "check") {
    const found = await checkDomain(mail.send, saved.provider_id, saved.status === "verified");
    return found ? save({ ...found, name: saved.domain }, saved.local_part, found.records?.length ? found.records : saved.records) : json({ error: "The records could not be checked. Try again." }, 502);
  }
  if (input.action === "test") {
    if (saved.status !== "verified") return json({ error: "Verify the domain before sending a test." }, 409);
    const { data: { user } } = await caller.auth.getUser(); // only ever to the person asking
    if (!user?.email) return json({ error: "Your account has no email address." }, 409);
    const sent = await askProvider(mail.send, "emails", { body: { from: `"Test" <${saved.local_part}@${saved.domain}>`, to: [user.email], subject: "Your sending address works",
      text: `This test came from ${saved.local_part}@${saved.domain}. Your certificate emails will now come from this address.` } });
    return sent ? save({ id: saved.provider_id, name: saved.domain, status: saved.status }, saved.local_part, saved.records, true) : json({ error: "The test could not be sent. Try again." }, 502);
  }
  return json({ error: "Invalid request." }, 400);
});
