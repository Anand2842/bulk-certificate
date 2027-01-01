import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";

const functions = new URL("../functions/", import.meta.url);
async function sources(folder = functions) {
  const files = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.isDirectory()) files.push(...await sources(new URL(`${entry.name}/`, folder)));
    else if (entry.name.endsWith(".ts")) files.push([new URL(entry.name, folder).pathname.split("/functions/")[1], await readFile(new URL(entry.name, folder), "utf8")]);
  }
  return files;
}

Deno.test("outreach and certificate emails share nothing but the list of people to leave alone", async () => {
  const files = await sources();
  assert.ok(files.length > 20);
  for (const [path, text] of files) {
    if (path.startsWith("outreach/")) assert.doesNotMatch(text, /mail\.ts|send-queue|MAIL_MODE|RESEND|api\.resend/i, "outreach cannot send through the certificate service");
    else assert.doesNotMatch(text, /outreach/i, `${path} does not know about outreach`);
  }
});

Deno.test("the unsubscribe button and the outreach check", async (test) => {
  const site = "https://site.example";
  const environment = { SUPABASE_URL: "https://database.example.test", SUPABASE_ANON_KEY: "a", SUPABASE_SERVICE_ROLE_KEY: "s", SITE_URL: site,
    EMAIL_FROM: "Certificates <certificates@mail.site.example>", OUTREACH_FROM: "hello@hi.site.example", OUTREACH_SECRET: "outreach-secret" };
  const before = Object.fromEntries(Object.keys(environment).map((key) => [key, Deno.env.get(key)]));
  const originalFetch = globalThis.fetch;
  const originalServe = Deno.serve;
  const handlers = [];
  const calls = [];
  let answers = {};
  try {
    for (const [key, value] of Object.entries(environment)) Deno.env.set(key, value);
    Deno.serve = (handler) => { handlers.push(handler); };
    globalThis.fetch = async (request, options = {}) => {
      const url = new URL(String(request));
      assert.equal(url.hostname, "database.example.test", "nothing else is called, so nothing is sent");
      const name = url.pathname.split("/").at(-1);
      const input = JSON.parse(options.body);
      calls.push({ name, input });
      return answers[name]?.(input) ?? Response.json(null);
    };
    await import("../functions/email-stop/index.ts");
    await import("../functions/outreach/index.ts");
    const [stop, outreach] = handlers;
    const id = "33333333-3333-4333-8333-333333333331";

    await test.step("one press stops the emails; opening the address does not", async () => {
      answers = { stop_certificate_emails: ({ _token }) => Response.json(_token === id) };
      const opened = await stop(new Request(`https://f.test/email-stop?id=${id}`));
      assert.equal(opened.status, 302); assert.equal(opened.headers.get("Location"), `${site}/emails/${id}`);
      const press = (query, body = "List-Unsubscribe=One-Click") => stop(new Request(`https://f.test/email-stop${query}`, { method: "POST", body, headers: { "Content-Type": "application/x-www-form-urlencoded" } }));
      assert.equal((await press(`?id=${id}`, "")).status, 405); assert.equal((await press("?id=x")).status, 404); assert.equal((await press("")).status, 404);
      assert.equal(calls.length, 0, "nothing stopped so far");
      assert.equal((await press(`?id=${id}`)).status, 200); assert.equal((await press(`?id=${id.replace("331", "332")}`)).status, 404);
      assert.deepEqual(calls.map(({ input }) => input._token), [id, id.replace("331", "332")]);
      answers = { stop_certificate_emails: () => Response.json({ message: "down" }, { status: 500 }) };
      assert.equal((await press(`?id=${id}`)).status, 500, "the mail app tries again");
    });

    const ask = async (body, secret = "outreach-secret") => { const response = await outreach(new Request("https://f.test", { method: "POST", headers: { Authorization: `Bearer ${secret}` }, body: JSON.stringify(body) })); return { status: response.status, body: await response.json().catch(() => null) }; };
    await test.step("outreach asks who may be written to, and reports stops", async () => {
      calls.length = 0;
      assert.equal((await ask({ action: "clear", emails: ["a@b.example"] }, "wrong")).status, 401); assert.equal((await ask({ action: "clear", emails: "a@b.example" })).status, 400); assert.equal(calls.length, 0);
      answers = { clear_outreach: () => Response.json({ paused: null, send: ["a@b.example"], skip: [] }), record_outreach_stop: ({ _reason }) => _reason === "complained" ? Response.json(true) : Response.json({ code: "PT400", message: "Unknown reason" }, { status: 400 }) };
      assert.deepEqual((await ask({ action: "clear", emails: ["a@b.example"] })).body.send, ["a@b.example"]);
      assert.deepEqual(await ask({ action: "stop", email: "a@b.example", reason: "complained" }), { status: 200, body: { paused: true } });
      assert.deepEqual(await ask({ action: "stop", email: "a@b.example", reason: "bored" }), { status: 400, body: { error: "Unknown reason" } });
    });
    await test.step("the two must come from separate subdomains", async () => {
      for (const from of ["x@mail.site.example", "x@site.example", "x@a.mail.site.example", "Name <x@MAIL.site.example>"]) {
        Deno.env.set("OUTREACH_FROM", from); calls.length = 0;
        assert.equal((await ask({ action: "clear", emails: ["a@b.example"] })).status, 409, from); assert.equal(calls.length, 0);
        assert.equal((await ask({ action: "stop", email: "a@b.example", reason: "complained" })).status, 200, "a stop is always taken");
      }
      Deno.env.set("OUTREACH_FROM", "x@notmail.site.example"); assert.equal((await ask({ action: "clear", emails: ["a@b.example"] })).status, 200);
      Deno.env.delete("OUTREACH_SECRET"); assert.equal((await ask({ action: "clear", emails: [] })).status, 503, "off until it is set up");
    });
  } finally {
    globalThis.fetch = originalFetch; Deno.serve = originalServe;
    for (const [key, value] of Object.entries(before)) if (value === undefined) Deno.env.delete(key); else Deno.env.set(key, value);
  }
});
