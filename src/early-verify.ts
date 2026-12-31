// Runs at the top of app.html, before the app has downloaded, so a scanned code gets its answer first on a slow phone.
// scripts/build-site.mjs puts it there. The app takes over the same answer, so each scan is looked up once.
import type { Database } from "@/integrations/supabase/types";
import { certificateVerdict, compareDetails, longDate, lookupCode } from "@/lib/verdict";
import { shownLanguage } from "../supabase/functions/_shared/languages.ts";

type Found = Database["public"]["Functions"]["get_certificate_verification_page"]["Returns"];
export interface EarlyLookup { token: string; answer: Promise<{ data: Found | null; error: unknown; status: number }> }
declare global { interface Window { earlyLookup?: EarlyLookup } }

function show(certificate: Found[number]) {
  const root = document.getElementById("root");
  if (!root) return void setTimeout(show, 30, certificate); // The page is still arriving.
  if (!window.earlyLookup) return; // The app got there first.
  const add = (parent: HTMLElement, tag: string, className: string, text = "") => {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return parent.appendChild(element);
  };
  const { active, title, text, state } = certificateVerdict(certificate.status);
  const page = document.createElement("main");
  page.id = "early-verify";
  page.className = "mx-auto max-w-[34rem] p-5 pt-20";
  const card = add(page, "div", `rounded-[20px] border bg-card p-6 ${active ? "border-success/25" : "border-warning/25"}`);
  add(card, "h1", `text-center font-heading text-2xl font-bold ${active ? "text-success" : "text-warning"}`, title);
  add(card, "p", "mt-1 text-center text-sm text-muted-foreground", text);
  add(card, "p", "mb-5 mt-3 text-center text-sm font-semibold", compareDetails);
  for (const [label, value] of [["Status", state], ["Issued to", certificate.recipient_name], ["Issued by", certificate.org_name], ["Issued on", longDate(certificate.issued_at)],
    ["Valid until", certificate.valid_until && ["active", "ended"].includes(certificate.status) && longDate(certificate.valid_until)], ["Code number", certificate.serial_number]]) {
    if (!value) continue;
    const row = add(card, "div", "flex justify-between border-b border-border py-2.5 text-sm last:border-0");
    add(row, "span", "text-muted-foreground", label!);
    add(row, "span", "max-w-[60%] break-words text-right font-medium text-foreground", value);
  }
  root.before(page);
}

const scanned = location.pathname.match(/^\/verify\/([^/]+)\/?$/)?.[1];
let token = "";
try { token = lookupCode(decodeURIComponent(scanned ?? "")); } catch { /* The app explains a damaged address. */ }
if (token && !/^print-/i.test(token)) {
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const answer = fetch(`${import.meta.env.VITE_SUPABASE_URL}/rest/v1/rpc/get_certificate_verification_page`, {
    method: "POST", headers: { apikey: key, "content-type": "application/json" }, body: JSON.stringify({ _token: token }),
  }).then(async (response) => {
    const body = await response.json();
    return response.ok ? { data: body as Found, error: null, status: response.status } : { data: null, error: body, status: response.status };
  }).catch((error: unknown) => ({ data: null, error, status: 0 }));
  window.earlyLookup = { token, answer };
  // Anything but a found certificate in English is left to the app, which has the other languages and can offer another try.
  void answer.then(({ data }) => { if (data?.[0] && shownLanguage(data[0].language) === "en") show(data[0]); });
}
