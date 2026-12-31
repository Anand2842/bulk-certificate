import { createClient } from "npm:@supabase/supabase-js@2.102.1";
import { database } from "./razorpay.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: corsHeaders });

/** Runs the handler for a signed-in caller. `caller` is a database client that acts as that person. */
export function signedIn(handler: (input: Record<string, unknown>, caller: typeof database) => Promise<Response>) {
  return async (request: Request) => {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
    if (request.method !== "POST") return json({ error: "Method unavailable." }, 405);
    const token = request.headers.get("Authorization")?.match(/^Bearer ([^ ]+)$/i)?.[1];
    if (!token) return json({ error: "Sign in first." }, 401);
    const { data: { user }, error } = await database.auth.getUser(token);
    if (error || !user) return json({ error: "Sign in first." }, 401);
    const input = await request.json().catch(() => null);
    if (!input || typeof input !== "object") return json({ error: "Invalid request." }, 400);
    const caller = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    return handler(input, caller);
  };
}
export const serveSignedIn = (handler: Parameters<typeof signedIn>[0]) => Deno.serve(signedIn(handler));

/** Database errors written for people to read. Anything else stays in the log. */
export const readableError = (error: { code?: string; message: string }) =>
  /^(PT4\d\d|42501|23514|22P02)$/.test(error.code ?? "") ? error.code === "23514" || error.code === "22P02" ? "Check the details and try again." : error.message : null;
