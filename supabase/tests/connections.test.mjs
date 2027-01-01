import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

// Webhooks, the API, the CRM and paying for offers, run for real with every outside service replaced by its stand-in.
Deno.test("connections and offer payments", async (test) => {
  const environment = {
    SUPABASE_URL: "https://database.example.test", SUPABASE_ANON_KEY: "fixture-anon", SUPABASE_SERVICE_ROLE_KEY: "fixture-service-role", SCHEDULE_SECRET: "fixture-schedule",
    RAZORPAY_MODE: "mock", RAZORPAY_WEBHOOK_SECRET: "fixture-webhook", WEBHOOK_MODE: "test", ZOHO_MODE: "test", SITE_URL: "https://new-domain.example",
  };
  const cleared = ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "MAIL_MODE", "RESEND_API_KEY", "EMAIL_FROM", "ZOHO_CLIENT_ID", "ZOHO_CLIENT_SECRET"];
  const before = Object.fromEntries([...Object.keys(environment), ...cleared].map((key) => [key, Deno.env.get(key)]));
  const { fetch: originalFetch } = globalThis;
  const originalServe = Deno.serve, originalDns = Deno.resolveDns;
  const handlers = [], background = [], outside = [], finished = [], settled = [], saved = [], calls = [];
  const tables = { test_messages: [], test_payments: [], payment_events: [], certificate_credit_orders: [] };
  const offerOrder = { id: "11111111-1111-4111-8111-111111111111", amount_paise: 99900, provider: null };
  const messageOrder = { id: "44444444-4444-4444-8444-444444444444", amount_paise: 3000, provider: null };
  let work = [];
  const refuse = (code, message) => ({ refused: { code, message } });
  const rpc = {
    claim_webhook_deliveries: () => work.shift() ?? null,
    finish_webhook_delivery: (input) => { finished.push(input); return null; },
    api_read: (input) => { calls.push(input); return input._what === "stats" ? { issued: 3 } : input._what === "certificates" ? refuse("PT403", "Institute only") : refuse("XX000", "secret detail"); },
    start_crm_connection: () => "22222222-2222-4222-8222-222222222222",
    use_crm_state: ({ _state }) => _state === "22222222-2222-4222-8222-222222222222" ? "org" : null,
    save_crm_connection: (input) => { saved.push(input); return null; },
    create_scan_offer_order: ({ _level }) => _level === "growth" ? offerOrder : refuse("PT400", "Choose one of the listed periods"),
    link_scan_offer_order: ({ _provider_order_id }) => { offerOrder.provider = _provider_order_id; return true; },
    settle_scan_offer_order: (input) => {
      if (input._provider_order_id !== offerOrder.provider) return null;
      if (input._amount_paise !== offerOrder.amount_paise) return refuse("PT409", "Captured payment does not match its order");
      settled.push(input); return "2027-04-01T00:00:00Z";
    },
  };
  Object.assign(rpc, {
    create_whatsapp_order: ({ _messages }) => _messages >= 100 ? messageOrder : refuse("PT400", "Choose from 100 to 1,00,000 messages"),
    link_whatsapp_order: ({ _provider_order_id }) => { messageOrder.provider = _provider_order_id; return true; },
    settle_whatsapp_order: (input) => input._provider_order_id !== messageOrder.provider ? null : input._amount_paise === messageOrder.amount_paise ? 100 : refuse("PT409", "Captured payment does not match its order"),
  });
  for (const name of ["run_end_dates", "queue_recipient_reminders", "queue_batch_copies", "queue_reports", "run_alerts", "clear_old_scan_details", "clear_old_leads"]) rpc[name] = () => 0;

  try {
    for (const [key, value] of Object.entries(environment)) Deno.env.set(key, value);
    for (const key of cleared) Deno.env.delete(key);
    Deno.serve = (handler) => { handlers.push(handler); };
    Deno.resolveDns = async (host, type) => type === "A" ? { "inside.example": ["10.0.0.5"], "hook.example": ["93.184.216.34"] }[host] ?? [] : [];
    globalThis.EdgeRuntime = { waitUntil: (job) => { background.push(job); } };
    globalThis.fetch = async (request, options = {}) => {
      const url = new URL(String(request));
      if (url.hostname !== "database.example.test") { outside.push({ url: url.href, ...options }); return new Response(null, { status: 200 }); }
      if (url.pathname === "/auth/v1/user") return Response.json({ id: "owner", app_metadata: {}, user_metadata: {} });
      const name = url.pathname.split("/").at(-1);
      if (url.pathname.includes("/rpc/")) {
        const answer = rpc[name](options.body ? JSON.parse(options.body) : {});
        return answer?.refused ? Response.json(answer.refused, { status: 400 }) : Response.json(answer);
      }
      if (options.method === "POST") { tables[name].push(...[JSON.parse(options.body)].flat()); return new Response(null, { status: 201 }); }
      const rows = tables[name].filter((row) => [...url.searchParams].every(([key, value]) => !value.startsWith("eq.") || String(row[key]) === value.slice(3)));
      return Response.json(rows);
    };
    for (const name of ["scheduled-work", "api", "crm-connect", "offer-checkout", "razorpay-webhook"]) await import(`../functions/${name}/index.ts`);
    const { isPrivate } = await import("../functions/_shared/webhooks.ts");
    const [schedule, api, crm, offers, razorpay] = handlers;
    const runSchedule = async () => { assert.equal((await schedule(new Request("https://f.test", { method: "POST", headers: { Authorization: "Bearer fixture-schedule" } }))).status, 200); await Promise.all(background.splice(0)); };
    const post = async (handler, body) => { const response = await handler(new Request("https://f.test", { method: "POST", headers: { Authorization: "Bearer session" }, body: JSON.stringify(body) })); return { status: response.status, body: await response.json() }; };
    const item = (id, url, more = {}) => ({ id, event: "lead.created", created_at: "2027-01-19T00:00:00Z", payload: { id: "lead", name: "Asha", phone: "919876543210" }, url, secret: "whsec_fixture", crm: null, ...more });

    await test.step("a webhook is signed, a refusal is kept for later, and a lead reaches the CRM", async () => {
      work = [[item("one", "https://hook.example/a"), item("two", "https://fail.example"), item("three", null, { crm: { accounts_url: "https://accounts.zoho.in", api_url: "x", refresh_token: "y" } })]];
      await runSchedule();
      assert.deepEqual(finished.map(({ _id, _delivered }) => [_id, _delivered]).sort(), [["one", true], ["three", true], ["two", false]]);
      const { headers, body } = tables.test_messages.find(({ id }) => id === "webhook-one").payload;
      const [, time, signature] = headers["Qertiva-Signature"].match(/^t=(\d+),v1=([a-f0-9]{64})$/);
      assert.equal(signature, createHmac("sha256", "whsec_fixture").update(`${time}.${JSON.stringify(body)}`).digest("hex"));
      assert.equal(tables.test_messages.find(({ id }) => id === "zoho-three").payload.data[0].Mobile, "+919876543210");
      assert.equal(outside.length, 0);
    });

    await test.step("with the stand-in off, a private address is never called and redirects are not followed", async () => {
      Deno.env.delete("WEBHOOK_MODE"); finished.length = 0;
      work = [[item("four", "https://inside.example/x"), item("five", "https://nowhere.example/x"), item("six", "https://hook.example/x")]];
      await runSchedule();
      assert.deepEqual(outside.map(({ url, redirect }) => [url, redirect]), [["https://hook.example/x", "manual"]]);
      assert.equal(finished.find(({ _id }) => _id === "four")._detail, "This address is not allowed");
      for (const ip of ["127.0.0.1", "10.1.1.1", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"]) assert.equal(isPrivate(ip), true, ip);
      for (const ip of ["8.8.8.8", "172.32.0.1", "100.128.0.1", "2606:4700::1111"]) assert.equal(isPrivate(ip), false, ip);
    });

    await test.step("the API needs a key, sends only its hash on, and hides internal errors", async () => {
      const get = async (path, key, method = "GET") => { const response = await api(new Request(`https://f.test/functions/v1/api/${path}`, { method, headers: key ? { Authorization: `Bearer ${key}` } : {} })); return { status: response.status, body: await response.json() }; };
      const key = `qk_${"a".repeat(64)}`;
      assert.equal((await get("stats")).status, 401); assert.equal((await get("stats", "wrong")).status, 401); assert.equal((await get("stats", key, "DELETE")).status, 405);
      assert.deepEqual(await get("stats", key), { status: 200, body: { issued: 3 } });
      assert.equal(JSON.stringify(calls).includes(key), false);
      assert.deepEqual(await get("certificates", key), { status: 403, body: { error: "Institute only" } });
      assert.equal((await get("leads?after=nonsense", key)).status, 400);
      const failed = await get("leads", key); assert.equal(failed.status, 500); assert.equal(failed.body.error.includes("secret"), false);
    });

    await test.step("the CRM is saved for the workspace that asked, and nothing else is accepted", async () => {
      const { body: { url } } = await post(crm, { organizationId: "org" });
      const visit = async (address) => (await crm(new Request(address))).headers.get("location");
      assert.equal(await visit(url), "https://new-domain.example/dashboard?view=connections&crm=connected");
      assert.deepEqual(saved, [{ _organization_id: "org", _accounts_url: "https://accounts.zoho.in", _api_url: "https://www.zohoapis.in", _refresh_token: "test-refresh" }]);
      assert.match(await visit(url.replace("accounts.zoho.in", "evil.example")), /crm=failed$/);
      assert.match(await visit(url.replace("22222222", "33333333")), /crm=failed$/);
      Deno.env.delete("ZOHO_MODE"); assert.equal((await post(crm, { organizationId: "org" })).status, 503);
    });

    await test.step("time for offers is paid once, by the browser or by the webhook", async () => {
      assert.equal((await post(offers, { action: "start", organizationId: "org", level: "wrong", days: 1 })).status, 409);
      const { body: order } = await post(offers, { action: "start", organizationId: "org", level: "growth", days: 90, amount: 1 });
      assert.equal(order.amount, 99900);
      const { body: paid } = await post(offers, { action: "mock-pay", orderId: order.orderId });
      const confirm = { action: "confirm", orderId: paid.razorpay_order_id, paymentId: paid.razorpay_payment_id, signature: paid.razorpay_signature };
      assert.equal((await post(offers, { ...confirm, signature: "0".repeat(64) })).status, 400);
      assert.equal((await post(offers, confirm)).body.endsAt, "2027-04-01T00:00:00Z");
      const event = async (id, change) => {
        const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { ...tables.test_payments.find(({ kind }) => kind === "payment").entity, ...change } } } });
        return (await razorpay(new Request("https://f.test", { method: "POST", body, headers: { "x-razorpay-event-id": id, "X-Razorpay-Signature": createHmac("sha256", "fixture-webhook").update(body).digest("hex") } }))).status;
      };
      assert.equal(await event("e1", {}), 204); assert.equal(await event("e2", { amount: 1 }), 204); assert.equal(await event("e3", { order_id: "order_other" }), 204);
      assert.deepEqual(tables.payment_events.map(({ outcome }) => outcome), ["settled", "mismatch", "other_order"]);
      assert.equal(new Set(settled.map(({ _provider_payment_id }) => _provider_payment_id)).size, 1);
    });

    await test.step("WhatsApp messages are bought the same way, at the database's price", async () => {
      const product = "whatsapp";
      assert.equal((await post(offers, { product, action: "start", organizationId: "org", messages: 5 })).status, 409);
      const { body: order } = await post(offers, { product, action: "start", organizationId: "org", messages: 100, amount: 1 });
      assert.equal(order.amount, 3000);
      const { body: paid } = await post(offers, { product, action: "mock-pay", orderId: order.orderId });
      const confirm = { product, action: "confirm", orderId: paid.razorpay_order_id, paymentId: paid.razorpay_payment_id, signature: paid.razorpay_signature };
      assert.equal((await post(offers, { ...confirm, signature: "0".repeat(64) })).status, 400);
      assert.equal((await post(offers, confirm)).body.messages, 100);
      const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: tables.test_payments.findLast(({ kind }) => kind === "payment").entity } } });
      assert.equal((await razorpay(new Request("https://f.test", { method: "POST", body, headers: { "x-razorpay-event-id": "e4", "X-Razorpay-Signature": createHmac("sha256", "fixture-webhook").update(body).digest("hex") } }))).status, 204);
      assert.equal(tables.payment_events.at(-1).outcome, "settled");
    });
  } finally {
    globalThis.fetch = originalFetch; Deno.serve = originalServe; Deno.resolveDns = originalDns;
    for (const [key, value] of Object.entries(before)) if (value === undefined) Deno.env.delete(key); else Deno.env.set(key, value);
  }
});
