import { database } from "../_shared/razorpay.ts";

const domainOf = (address?: string) => address?.match(/@([^\s@>]+)>?\s*$/)?.[1].toLowerCase();
const within = (one: string, other: string) => one === other || one.endsWith(`.${other}`);

/**
 * For the tool that writes to people who are not customers. This sends nothing. It answers who may be written to today,
 * and takes in stops, bounces and spam reports. Certificate emails never call it and do not know if it is paused.
 */
Deno.serve(async (request) => {
  const secret = Deno.env.get("OUTREACH_SECRET");
  const outreach = domainOf(Deno.env.get("OUTREACH_FROM"));
  if (!secret || !outreach) return new Response(null, { status: 503 });
  if (request.method !== "POST" || request.headers.get("Authorization") !== `Bearer ${secret}`) return new Response(null, { status: 401 });

  const { action, emails, email, reason } = await request.json().catch(() => ({}));
  if (action === "stop") {
    const { data, error } = await database.rpc("record_outreach_stop", { _email: email ?? "", _reason: reason ?? "" });
    if (error) return Response.json({ error: error.message }, { status: error.code === "PT400" ? 400 : 500 });
    return Response.json({ paused: data });
  }
  if (action !== "clear" || !Array.isArray(emails) || !emails.every((value) => typeof value === "string")) return Response.json({ error: "Invalid request." }, { status: 400 });
  // Spam reports count against the address they come from, and against the domain above it. Two subdomains side by side are safe.
  const certificates = domainOf(Deno.env.get("EMAIL_FROM"));
  if (certificates && (within(outreach, certificates) || within(certificates, outreach))) {
    return Response.json({ error: "Outreach and certificate emails need separate subdomains. Change OUTREACH_FROM or EMAIL_FROM." }, { status: 409 });
  }
  const { data, error } = await database.rpc("clear_outreach", { _emails: emails });
  if (error) return Response.json({ error: error.message }, { status: error.code === "PT400" ? 400 : 500 });
  return Response.json(data);
});
