import { database } from "../_shared/razorpay.ts";
import { siteUrl } from "../_shared/site.ts";

/** The unsubscribe button that mail apps show. They send a POST (RFC 8058). Opening the address stops nothing, because mail scanners open links: it leads to the page that asks. */
Deno.serve(async (request) => {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return new Response(null, { status: 404 });
  if (request.method === "GET") return new Response(null, { status: 302, headers: { Location: `${siteUrl()}/emails/${id}` } });
  if (request.method !== "POST" || !(await request.text()).includes("List-Unsubscribe=One-Click")) return new Response(null, { status: 405 });
  const { data, error } = await database.rpc("stop_certificate_emails", { _token: id });
  if (error) console.error("Could not stop emails", error);
  return new Response(null, { status: error ? 500 : data ? 200 : 404 });
});
