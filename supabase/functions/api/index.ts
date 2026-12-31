import { database } from "../_shared/razorpay.ts";

const statuses: Record<string, number> = { PT400: 400, PT401: 401, PT403: 403, PT404: 404, PT429: 429 };

/** GET /stats, /leads or /certificates, with an API key from the dashboard. Read only. */
Deno.serve(async (request) => {
  if (request.method !== "GET") return Response.json({ error: "Only GET is available." }, { status: 405 });
  const key = request.headers.get("Authorization")?.match(/^Bearer (qk_[a-f0-9]{64})$/)?.[1];
  if (!key) return Response.json({ error: "Send your API key as a Bearer token." }, { status: 401 });
  const url = new URL(request.url);
  const after = url.searchParams.get("after");
  if (after !== null && Number.isNaN(Date.parse(after))) return Response.json({ error: "`after` must be a date and time." }, { status: 400 });
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
  const { data, error } = await database.rpc("api_read", {
    _key_hash: Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join(""), _what: url.pathname.replace(/\/+$/, "").split("/").at(-1), _after: after,
  });
  if (!error) return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  const status = statuses[error.code ?? ""];
  if (!status) console.error("API call failed", error);
  return Response.json({ error: status ? error.message : "Something went wrong. Try again." }, { status: status ?? 500 });
});
