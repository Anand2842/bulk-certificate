import assert from "node:assert/strict";
import { certificateMessage } from "../functions/certificate-email/message.ts";
import { languages } from "../functions/_shared/languages.ts";

const site = "https://site.example";
const item = { id: "33333333-3333-4333-8333-333333333331", email: "a@example.test", reply_to: null, recipient_name: "அருண் <b>குமார்</b>", recipient_token: "token-1",
  code: "QRT-1", org_name: "Asha & Sons", org_logo_url: null, color: null, show_qertiva: true, valid_until: "2027-03-05T18:29:59Z", note: "The register\nsays <i>Rao</i>" };
const kinds = ["certificate", "unopened", "share", "ending", "request_declined"];
const script = { hi: /[\u0900-\u097f]/, mr: /[\u0900-\u097f]/, ta: /[\u0b80-\u0bff]/, te: /[\u0c00-\u0c7f]/, kn: /[\u0c80-\u0cff]/, ml: /[\u0d00-\u0d7f]/, bn: /[\u0980-\u09ff]/ };
const english = (kind) => certificateMessage({ ...item, kind }, "mail@example.test", site);

for (const language of languages) language.signedOff = language.code === "en"; // Each test switches on what it needs.

Deno.test("an email stays in English until its language is signed off", () => {
  for (const kind of kinds) for (const language of [...Object.keys(script), "xx", null]) {
    assert.deepEqual(certificateMessage({ ...item, kind, language }, "mail@example.test", site), english(kind));
  }
});

Deno.test("a signed-off language is used for every line of every email", () => {
  for (const language of languages.filter(({ code }) => code !== "en")) {
    language.signedOff = true;
    try {
      for (const kind of [...kinds, "corrected"]) {
        const message = certificateMessage({ ...item, kind, corrected: kind === "corrected", language: language.code }, "mail@example.test", site);
        assert.match(message.subject, script[language.code]);
        assert.match(message.html, new RegExp(`<html lang="${language.code}">`));
        assert.doesNotMatch(message.html + message.text + message.subject, /\{\w+\}|undefined|Hello|Stop emails|Certificate code|This link is|Sent by/);
        assert.doesNotMatch(message.html, /<b>|<i>|Asha & Sons/);
        assert.match(message.text, /https:\/\/site\.example\/c\/token-1/);
        assert.match(message.text, /: https:\/\/site\.example\/emails\/33333333-3333-4333-8333-333333333331$/);
        assert.equal(message.headers["List-Unsubscribe"], `<https://site.example/functions/v1/email-stop?id=${item.id}>`);
        if (kind === "ending") assert.match(message.subject, /5.*2027|2027.*5/);
        if (kind === "request_declined") assert.match(message.text, /The register says <i>Rao<\/i>/);
      }
    } finally { language.signedOff = false; }
  }
});

Deno.test("WhatsApp uses a language only when it is signed off here and its template is approved by Meta", async () => {
  const environment = { SUPABASE_URL: "https://database.example.test", SUPABASE_ANON_KEY: "a", SUPABASE_SERVICE_ROLE_KEY: "s", WHATSAPP_MODE: "test", WHATSAPP_TEMPLATE: "certificate_ready", WHATSAPP_LANGUAGES: "hi, ta" };
  const before = Object.fromEntries(Object.keys(environment).map((key) => [key, Deno.env.get(key)]));
  const [originalFetch, originalServe] = [globalThis.fetch, Deno.serve];
  const background = [];
  const sent = [];
  let handler;
  let group = null;
  try {
    for (const [key, value] of Object.entries(environment)) Deno.env.set(key, value);
    Deno.serve = (serve) => { handler = serve; };
    globalThis.EdgeRuntime = { waitUntil: (work) => background.push(work) };
    globalThis.fetch = async (request, options = {}) => {
      const url = new URL(String(request));
      if (url.pathname === "/auth/v1/user") return Response.json({ id: "caller" });
      if (url.pathname.endsWith("/test_messages")) { sent.push(JSON.parse(options.body).payload.template.language.code); return new Response(null, { status: 201 }); }
      if (url.pathname.endsWith("/claim_certificate_whatsapp")) { const next = group; group = null; return Response.json(next); }
      return new Response(null, { status: 204 });
    };
    await import("../functions/certificate-whatsapp/index.ts");
    const send = async () => {
      sent.length = 0;
      group = { group_id: "g", messages: ["ta", "te", null].map((language, index) => ({ id: String(index), phone: "+919000000000", recipient_name: "A", recipient_token: "t", code: "c", org_name: "o", language })) };
      await handler(new Request("https://f.test", { method: "POST", headers: { Authorization: "Bearer session", "content-type": "application/json" }, body: JSON.stringify({ action: "continue" }) }));
      await Promise.all(background.splice(0));
      return [...sent].sort();
    };
    assert.deepEqual(await send(), ["en", "en", "en"]);
    const both = languages.filter(({ code }) => ["ta", "te"].includes(code));
    both.forEach((language) => { language.signedOff = true; });
    try { assert.deepEqual(await send(), ["en", "en", "ta"]); } finally { both.forEach((language) => { language.signedOff = false; }); }
  } finally {
    globalThis.fetch = originalFetch; Deno.serve = originalServe;
    for (const [key, value] of Object.entries(before)) if (value === undefined) Deno.env.delete(key); else Deno.env.set(key, value);
  }
});
