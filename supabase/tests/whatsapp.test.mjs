import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

// Runs the real functions against a fake database and a fake WhatsApp.
Deno.test("WhatsApp messages", async (test) => {
  const environment = {
    SUPABASE_URL: "https://database.example.test",
    SUPABASE_ANON_KEY: "fixture-anon",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-service-role",
    WHATSAPP_ACCESS_TOKEN: "fixture-token",
    WHATSAPP_PHONE_NUMBER_ID: "1000",
    WHATSAPP_TEMPLATE: "certificate_ready",
    WHATSAPP_APP_SECRET: "fixture-app-secret",
    WHATSAPP_VERIFY_TOKEN: "fixture-verify",
  };
  const originalEnvironment = Object.fromEntries(Object.keys(environment).map((key) => [key, Deno.env.get(key)]));
  const originalFetch = globalThis.fetch;
  const originalServe = Deno.serve;
  const handlers = [];
  const background = [];
  const rpcCalls = [];
  let sent = [];
  let groups = [];
  let answer;
  const called = (name) => rpcCalls.filter((call) => call.name === name).map((call) => call.input);
  const reset = () => { rpcCalls.length = 0; sent = []; groups = []; };
  const id = (index) => `22222222-2222-4222-8222-${String(index).padStart(12, "0")}`;
  const messages = (count) => Array.from({ length: count }, (_, index) => ({
    id: id(index), phone: `+91900000000${index}`, recipient_name: "Asha\nRao", recipient_token: "33333333-3333-4333-8333-333333333333", code: "QRT-1", org_name: "Good Institute",
  }));
  const refusal = (code, status = 400) => Response.json({ error: { code, message: `Problem ${code}` } }, { status });

  try {
    for (const [key, value] of Object.entries(environment)) Deno.env.set(key, value);
    Deno.serve = (handler) => { handlers.push(handler); };
    globalThis.EdgeRuntime = { waitUntil: (work) => background.push(work) };
    globalThis.fetch = (request, options) => {
      const url = new URL(String(request));
      const body = options?.body ? JSON.parse(options.body) : null;
      if (url.pathname === "/auth/v1/user") return Promise.resolve(Response.json({ id: "caller" }));
      if (url.pathname.startsWith("/rest/v1/rpc/")) {
        const name = url.pathname.slice("/rest/v1/rpc/".length);
        rpcCalls.push({ name, input: body, authorization: new Headers(options.headers).get("authorization") });
        if (name === "queue_certificate_whatsapp") {
          return Promise.resolve(body._consent ? Response.json({ queued: 1 }) : Response.json({ code: "PT400", message: "Confirm that the recipients agreed" }, { status: 400 }));
        }
        return Promise.resolve(name === "claim_certificate_whatsapp" ? Response.json(groups.shift() ?? null) : new Response(null, { status: 204 }));
      }
      if (url.href === "https://graph.facebook.com/v26.0/1000/messages") {
        sent.push({ body, authorization: new Headers(options.headers).get("authorization") });
        return Promise.resolve().then(() => answer(body));
      }
      throw new Error(`Unexpected request: ${url}`);
    };

    await import("../functions/certificate-whatsapp/index.ts");
    await import("../functions/whatsapp-webhook/index.ts");
    const [send, webhook] = handlers;
    const call = async (body, headers = { Authorization: "Bearer session" }) => {
      const response = await send(new Request("http://localhost", { method: "POST", headers, body: JSON.stringify(body) }));
      await Promise.all(background.splice(0));
      return response;
    };
    const results = () => called("finish_certificate_whatsapp").flatMap((input) => input._results);

    await test.step("needs sign-in, consent and a complete setup", async () => {
      assert.equal((await call({ batchId: "b", consent: true }, {})).status, 401);
      assert.equal((await call({ batchId: "b", consent: "yes" })).status, 409);
      assert.equal(rpcCalls[0].authorization, "Bearer session");
      Deno.env.delete("WHATSAPP_TEMPLATE");
      assert.equal((await call({ batchId: "b", consent: true })).status, 503);
      Deno.env.set("WHATSAPP_TEMPLATE", environment.WHATSAPP_TEMPLATE);
      assert.equal(sent.length, 0);
    });

    await test.step("sends only the approved template, with the private link", async () => {
      reset();
      groups = [{ group_id: "g", messages: messages(1) }];
      answer = () => Response.json({ messages: [{ id: "wamid.1" }] });
      assert.equal((await call({ batchId: "b", consent: true })).status, 200);
      assert.equal(sent[0].authorization, "Bearer fixture-token");
      assert.deepEqual([sent[0].body.to, sent[0].body.type, sent[0].body.template.name, sent[0].body.biz_opaque_callback_data], ["+919000000000", "template", "certificate_ready", id(0)]);
      assert.deepEqual(sent[0].body.template.components.map(({ parameters }) => parameters.map(({ text }) => text)), [["Asha Rao", "Good Institute", "QRT-1"], ["33333333-3333-4333-8333-333333333333"]]);
      assert.deepEqual(results(), [{ id: id(0), status: "sent", provider_id: "wamid.1" }]);
    });

    await test.step("an unclear answer is not retried, a refusal is explained", async () => {
      reset();
      groups = [{ group_id: "g", messages: messages(4) }];
      answer = ({ to }) => {
        if (to.endsWith("0")) throw new TypeError("connection lost");
        if (to.endsWith("1")) return new Response("Bad gateway", { status: 502 });
        return to.endsWith("2") ? refusal(131026) : Response.json({ messages: [{ id: "wamid.3" }] });
      };
      await call({ batchId: "b", consent: true });
      assert.equal(sent.length, 4);
      assert.deepEqual(results().map(({ status }) => status), ["unconfirmed", "unconfirmed", "failed", "sent"]);
    });

    await test.step("over a limit the message goes back to the queue, and sending stops", async () => {
      reset();
      groups = [{ group_id: "g", messages: messages(2) }, { group_id: "h", messages: messages(1) }];
      answer = ({ to }) => to.endsWith("0") ? Response.json({ messages: [{ id: "wamid.4" }] }) : refusal(130429, 429);
      await call({ action: "continue" });
      assert.deepEqual(results().map(({ status }) => status), ["sent", "queued"]);
      assert.equal(called("claim_certificate_whatsapp").length, 1);
      assert.equal(called("queue_certificate_whatsapp").length, 0);
    });

    await test.step("a bad token or template stops sending", async () => {
      reset();
      groups = [{ group_id: "g", messages: messages(1) }, { group_id: "h", messages: messages(1) }];
      answer = () => refusal(190, 401);
      await call({ action: "continue" });
      assert.equal(sent.length, 1);
      assert.match(results()[0].detail, /not set up/);
    });

    await test.step("the webhook answers only Meta's check", async () => {
      const check = (token) => webhook(new Request(`http://localhost?hub.mode=subscribe&hub.challenge=42&hub.verify_token=${token}`));
      assert.equal(await (await check("fixture-verify")).text(), "42");
      assert.equal((await check("wrong")).status, 403);
    });

    await test.step("delivery events and STOP replies are recorded, forgeries are not", async () => {
      reset();
      const deliver = (value, { key = environment.WHATSAPP_APP_SECRET, number = "1000" } = {}) => {
        const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: number }, ...value } }] }] });
        return webhook(new Request("http://localhost", { method: "POST", body, headers: { "X-Hub-Signature-256": `sha256=${createHmac("sha256", key).update(body).digest("hex")}` } }));
      };
      const read = { statuses: [{ id: "wamid.1", status: "read", biz_opaque_callback_data: id(0) }] };
      assert.equal((await deliver(read, { key: "other" })).status, 401);
      assert.equal((await deliver(read, { number: "2000" })).status, 200);
      const text = (from, body) => ({ from, type: "text", text: { body } });
      assert.equal((await deliver({ messages: [text("919000000009", "Please don't stop the classes")] })).status, 200);
      assert.equal(rpcCalls.length, 0);
      await deliver(read);
      await deliver({ statuses: [{ id: "wamid.2", status: "failed", errors: [{ code: 131050, title: "Stopped", error_data: { details: "User stopped messages" } }] }] });
      await deliver({ messages: [text("919000000001", " Stop. "), text("919000000002", "बंद"), text("919000000003", "Thank you")] });
      assert.deepEqual(called("record_whatsapp_events"), [
        { _events: [{ id: id(0), provider_id: "wamid.1", status: "read", detail: null, stop: false }], _stopped: [] },
        { _events: [{ id: null, provider_id: "wamid.2", status: "failed", detail: "User stopped messages", stop: true }], _stopped: [] },
        { _events: [], _stopped: ["+919000000001", "+919000000002"] },
      ]);
    });
  } finally {
    globalThis.fetch = originalFetch;
    Deno.serve = originalServe;
    delete globalThis.EdgeRuntime;
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
});
