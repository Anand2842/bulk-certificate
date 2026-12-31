import { json, readableError, signedIn } from "../_shared/http.ts";
import { database } from "../_shared/razorpay.ts";
import { siteUrl } from "../_shared/site.ts";
import { zohoRegion, zohoSetup, zohoToken } from "../_shared/zoho.ts";

const callback = () => `${Deno.env.get("SUPABASE_URL")}/functions/v1/crm-connect`;

/** Gives the address where the issuer agrees to connect. */
const start = signedIn(async (input, caller) => {
  const setup = zohoSetup();
  if (!setup) return json({ error: "Connecting Zoho is not available yet." }, 503);
  const { data: state, error } = await caller.rpc("start_crm_connection", { _organization_id: input.organizationId });
  if (error) return json({ error: readableError(error) ?? "Could not start. Try again." }, readableError(error) ? 409 : 500);
  if (setup.test) return json({ url: `${callback()}?${new URLSearchParams({ state, code: "test", "accounts-server": "https://accounts.zoho.in" })}` });
  return json({ url: `https://accounts.zoho.in/oauth/v2/auth?${new URLSearchParams({
    scope: "ZohoCRM.modules.leads.CREATE", client_id: setup.id, response_type: "code", access_type: "offline", prompt: "consent", redirect_uri: callback(), state,
  })}` });
});

/** Zoho sends the browser back here. The one-time state says which workspace asked. */
async function finish(url: URL) {
  const back = (result: string) => Response.redirect(`${siteUrl()}/dashboard?view=connections&crm=${result}`, 303);
  const [state, code] = ["state", "code"].map((name) => url.searchParams.get(name));
  const region = zohoRegion(url.searchParams.get("accounts-server") ?? "https://accounts.zoho.in");
  if (!code || !region || !/^[0-9a-f-]{36}$/.test(state ?? "")) return back("failed");
  const { data: organization, error } = await database.rpc("use_crm_state", { _state: state });
  if (error || !organization) return back("failed");
  try {
    const { refresh_token } = await zohoToken(region.accounts, { grant_type: "authorization_code", code, redirect_uri: callback() });
    if (!refresh_token) return back("failed");
    const { error: saveError } = await database.rpc("save_crm_connection", { _organization_id: organization, _accounts_url: region.accounts, _api_url: region.api, _refresh_token: refresh_token });
    if (saveError) throw saveError;
    return back("connected");
  } catch (reason) {
    console.error("Zoho could not be connected", reason);
    return back("failed");
  }
}

Deno.serve((request) => request.method === "GET" ? finish(new URL(request.url)) : start(request));
