import { database } from "./razorpay.ts";

/** Answers like Resend's HTTP API, whichever of the two is behind it. */
export type Mailer = (path: string, options?: { key?: string; body?: unknown; method?: string }) => Promise<Response>;

const resend: Mailer = (path, { key, body, method = "POST" } = {}) => fetch(`https://api.resend.com/${path}`, {
  method,
  headers: {
    Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`,
    "Content-Type": "application/json",
    ...(key ? { "Idempotency-Key": key } : {}),
  },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  signal: AbortSignal.timeout(30_000),
});

type Message = { to: string[] };
type TestDomain = { id: string; name: string; status: string; records: unknown[] };
const testDomains = new Map<string, TestDomain>();

/** Sends nothing. Messages go to the test_messages table, and a repeated key gives the same answer, as Resend does. */
const testInbox: Mailer = async (path, { key = crypto.randomUUID(), body, method = "POST" } = {}) => {
  if (path === "emails" || path === "emails/batch") {
    const messages = (path === "emails" ? [body] : body) as Message[];
    const rows = messages.map((message, index) => ({ id: `test-${key}-${index}`, channel: "email", recipient: message.to.join(", "), payload: message }));
    const { error } = await database.from("test_messages").upsert(rows, { onConflict: "id", ignoreDuplicates: true });
    if (error) return Response.json({ name: "test_inbox_error", message: error.message }, { status: 500 });
    return Response.json(path === "emails" ? { id: rows[0].id } : { data: rows.map(({ id }) => ({ id })) });
  }
  const [area, id, action] = path.split("/");
  if (area !== "domains") return Response.json({ message: "Not found" }, { status: 404 });
  if (method === "POST" && !id) {
    const { name } = body as { name: string };
    const domain = { id: `test-domain-${name}`, name, status: "not_started", records: [
      { record: "DKIM", name: "resend._domainkey", type: "TXT", value: "p=test-key", status: "not_started" },
      { record: "SPF", name: "send", type: "MX", value: "feedback-smtp.test", priority: 10, status: "not_started" },
      { record: "SPF", name: "send", type: "TXT", value: "v=spf1 include:test ~all", status: "not_started" },
    ] };
    testDomains.set(domain.id, domain);
    return Response.json(domain);
  }
  // A name containing "fail" never verifies, so both outcomes can be tried.
  const name = decodeURIComponent(id).replace("test-domain-", "");
  const status = name.includes("fail") ? "failed" : "verified";
  const domain = testDomains.get(decodeURIComponent(id)) ?? { id, name, status, records: [] };
  if (action === "verify") { domain.status = status; testDomains.set(domain.id, domain); }
  return Response.json(domain);
};

/** MAIL_MODE=test uses the test inbox. Otherwise email needs RESEND_API_KEY and EMAIL_FROM, and is off without them. */
export function mailSetup() {
  const test = Deno.env.get("MAIL_MODE") === "test";
  const from = Deno.env.get("EMAIL_FROM") || (test ? "certificates@test.invalid" : "");
  if (!from || (!test && !Deno.env.get("RESEND_API_KEY"))) return null;
  return { send: test ? testInbox : resend, from, test };
}
