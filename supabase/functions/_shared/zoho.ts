import { database } from "./razorpay.ts";

/** Zoho keeps each customer in one region and says which when they connect. No other address is ever given the client secret. */
const regions: Record<string, string> = {
  "https://accounts.zoho.in": "https://www.zohoapis.in", "https://accounts.zoho.com": "https://www.zohoapis.com", "https://accounts.zoho.eu": "https://www.zohoapis.eu",
  "https://accounts.zoho.com.au": "https://www.zohoapis.com.au", "https://accounts.zoho.jp": "https://www.zohoapis.jp", "https://accounts.zoho.sa": "https://www.zohoapis.sa",
};
export const zohoRegion = (accounts: string) => regions[accounts] ? { accounts, api: regions[accounts] } : null;

/** ZOHO_MODE=test connects to nothing and keeps each lead in test_messages. Otherwise it needs the two ZOHO_ keys, and is off without them. */
export function zohoSetup() {
  if (Deno.env.get("ZOHO_MODE") === "test") return { id: "test", secret: "test", test: true };
  const id = Deno.env.get("ZOHO_CLIENT_ID"), secret = Deno.env.get("ZOHO_CLIENT_SECRET");
  return id && secret ? { id, secret, test: false } : null;
}

export async function zohoToken(accounts: string, values: Record<string, string>) {
  const setup = zohoSetup();
  if (!setup) throw new Error("Zoho is not set up");
  if (setup.test) return { access_token: "test", refresh_token: "test-refresh" };
  const response = await fetch(`${accounts}/oauth/v2/token`, {
    method: "POST", body: new URLSearchParams({ client_id: setup.id, client_secret: setup.secret, ...values }), signal: AbortSignal.timeout(15_000),
  });
  const answer = await response.json().catch(() => null);
  if (!answer?.access_token) throw new Error("Zoho refused the connection. Connect it again.");
  return answer as { access_token: string; refresh_token?: string };
}

export type Lead = { id: string; name: string; phone: string; course?: string | null; offer?: string | null };

export async function addZohoLead(crm: { accounts_url: string; api_url: string; refresh_token: string }, id: string, lead: Lead) {
  const body = { data: [{ Last_Name: lead.name, Mobile: `+${lead.phone}`, Lead_Source: "Qertiva verification page", Description: [lead.offer, lead.course && `Certificate course: ${lead.course}`].filter(Boolean).join(". ") }] };
  if (zohoSetup()?.test) {
    const { error } = await database.from("test_messages").upsert({ id: `zoho-${id}`, channel: "webhook", recipient: "zoho", payload: body });
    if (error) throw error;
    return;
  }
  const region = zohoRegion(crm.accounts_url);
  if (!region) throw new Error("Unknown Zoho region");
  const { access_token } = await zohoToken(region.accounts, { grant_type: "refresh_token", refresh_token: crm.refresh_token });
  const response = await fetch(`${region.api}/crm/v8/Leads`, {
    method: "POST", headers: { Authorization: `Zoho-oauthtoken ${access_token}`, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Zoho answered ${response.status}`);
}
