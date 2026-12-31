import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

// Runs the real functions with every provider replaced by its stand-in. Any call to a real provider fails the test.
Deno.test("the stand-ins for email and payments", async (test) => {
  const environment = {
    SUPABASE_URL: "https://database.example.test", SUPABASE_ANON_KEY: "fixture-anon", SUPABASE_SERVICE_ROLE_KEY: "fixture-service-role",
    MAIL_MODE: "test", RAZORPAY_MODE: "mock", RAZORPAY_WEBHOOK_SECRET: "fixture-webhook-secret", SITE_URL: "https://new-domain.example/",
  };
  const cleared = ["RESEND_API_KEY", "EMAIL_FROM", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET"];
  const before = Object.fromEntries([...Object.keys(environment), ...cleared].map((key) => [key, Deno.env.get(key)]));
  const originalFetch = globalThis.fetch;
  const originalServe = Deno.serve;
  const handlers = [];
  const background = [];
  const tables = { test_messages: [], test_payments: [], payment_events: [] };
  const order = { id: "11111111-1111-4111-8111-111111111111", account_id: "owner", quantity: 100, amount_paise: 49900, provider_order_id: null, paid_at: null, provider_payment_id: null };
  let balance = 0;
  let groups = [];
  const finished = [];
  const refunds = [];

  const matches = (row, params) => [...params].every(([key, value]) => {
    if (["select", "on_conflict", "columns", "order", "limit"].includes(key)) return true;
    const actual = key === "entity->>receipt" ? row.entity.receipt : row[key];
    return value.startsWith("eq.") ? String(actual) === value.slice(3) : value === "is.null" ? actual === null : value === "not.is.null" ? actual !== null : assert.fail(`${key}=${value}`);
  });
  const rpc = {
    create_certificate_credit_order: () => order.id,
    settle_certificate_credit_order: ({ _provider_order_id, _provider_payment_id, _amount_paise }) => {
      assert.equal(_provider_order_id, order.provider_order_id);
      assert.equal(_amount_paise, order.amount_paise);
      if (!order.paid_at) { order.paid_at = "now"; order.provider_payment_id = _provider_payment_id; balance += order.quantity; }
      return balance;
    },
    begin_credit_refund: () => ({ id: "22222222-2222-4222-8222-222222222222", payment_id: order.provider_payment_id, amount_paise: 49900 }),
    record_credit_refund: (input) => { refunds.push(input); return input._status; },
    queue_certificate_emails: () => ({ queued: 2 }),
    claim_certificate_emails: () => groups.shift() ?? null,
    finish_certificate_emails: (input) => { finished.push(input); return null; },
  };

  try {
    for (const [key, value] of Object.entries(environment)) Deno.env.set(key, value);
    for (const key of cleared) Deno.env.delete(key);
    Deno.serve = (handler) => { handlers.push(handler); };
    globalThis.EdgeRuntime = { waitUntil: (work) => { background.push(work); } };
    globalThis.fetch = async (request, options = {}) => {
      const url = new URL(String(request));
      assert.equal(url.hostname, "database.example.test", `called ${url.hostname}`);
      if (url.pathname === "/auth/v1/user") return Response.json({ id: "owner", app_metadata: {}, user_metadata: {} });
      const name = url.pathname.split("/").at(-1);
      if (url.pathname.includes("/rpc/")) return Response.json(rpc[name](options.body ? JSON.parse(options.body) : {}));
      const single = new Headers(options.headers).get("accept")?.includes("vnd.pgrst.object");
      if (name === "certificate_credit_orders") {
        if (options.method === "PATCH") Object.assign(order, JSON.parse(options.body));
        const rows = matches(order, url.searchParams) ? [order] : [];
        return Response.json(single ? rows[0] : rows);
      }
      if (options.method === "POST") {
        for (const row of [JSON.parse(options.body)].flat()) if (!tables[name].some(({ id }) => id && id === row.id)) tables[name].push(row);
        return new Response(null, { status: 201 });
      }
      return Response.json(tables[name].filter((row) => matches(row, url.searchParams)));
    };
    await import("../functions/certificate-checkout/index.ts");
    await import("../functions/razorpay-webhook/index.ts");
    await import("../functions/certificate-refund/index.ts");
    await import("../functions/certificate-email/index.ts");
    const [checkout, webhook, refund, email] = handlers;
    const call = async (handler, body) => {
      const response = await handler(new Request("https://functions.example.test", { method: "POST", headers: { Authorization: "Bearer session" }, body: JSON.stringify(body) }));
      return { status: response.status, body: await response.json() };
    };

    let paid;
    await test.step("an order is made, paid, confirmed and credited once", async () => {
      const { body: started } = await call(checkout, { action: "start", quantity: 100, amount: 49900 });
      assert.match(started.orderId, /^order_mock/);
      assert.equal(started.keyId, "rzp_mock");
      ({ body: paid } = await call(checkout, { action: "mock-pay", orderId: started.orderId }));
      const confirm = { action: "confirm", orderId: paid.razorpay_order_id, paymentId: paid.razorpay_payment_id, signature: paid.razorpay_signature };
      assert.equal((await call(checkout, { ...confirm, signature: "0".repeat(64) })).status, 400);
      assert.equal((await call(checkout, confirm)).body.balance, 100);
      assert.equal((await call(checkout, confirm)).body.balance, 100);
    });

    await test.step("the webhook accepts a signed event, once, and refuses a forged one", async () => {
      const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: tables.test_payments.find(({ kind }) => kind === "payment").entity } } });
      const send = (signature) => webhook(new Request("https://functions.example.test", { method: "POST", body, headers: { "X-Razorpay-Signature": signature, "x-razorpay-event-id": "event-1" } }));
      assert.equal((await send("0".repeat(64))).status, 401);
      const signature = createHmac("sha256", environment.RAZORPAY_WEBHOOK_SECRET).update(body).digest("hex");
      assert.equal((await send(signature)).status, 204);
      assert.equal((await send(signature)).status, 204);
      assert.equal(balance, 100);
    });

    await test.step("a refund asked for twice is made once", async () => {
      const input = { orderId: order.id, quantity: 100, reason: "Test" };
      assert.deepEqual((await call(refund, input)).body, { status: "processed", amount: 49900 });
      await call(refund, input);
      assert.equal(tables.test_payments.filter(({ kind }) => kind === "refund").length, 1);
      assert.equal(refunds[0]._provider_refund_id, refunds[1]._provider_refund_id);
    });

    await test.step("emails land in the test inbox, with links to the configured address", async () => {
      const item = (n) => ({ id: `33333333-3333-4333-8333-33333333333${n}`, email: `person${n}@example.test`, reply_to: null, recipient_name: `Person ${n}`,
        recipient_token: "44444444-4444-4444-8444-444444444444", code: `QRT-${n}`, org_name: "Asha Institute", org_logo_url: null, color: null });
      const group = { group_id: "group-1", emails: [item(1), item(2)] };
      groups = [group, group];
      assert.equal((await call(email, { batchId: "batch" })).body.queued.queued, 2);
      await Promise.all(background);
      assert.deepEqual(tables.test_messages.map(({ recipient }) => recipient), ["person1@example.test", "person2@example.test"]);
      assert.match(tables.test_messages[0].payload.text, /https:\/\/new-domain\.example\/c\/4444/);
      assert.equal(finished[0]._results[0].provider_id, finished[1]._results[0].provider_id);
    });

    await test.step("a live key switches the payment stand-in off, and no setting at all switches both off", async () => {
      Deno.env.set("RAZORPAY_KEY_ID", "rzp_live_fixture");
      assert.equal((await call(checkout, { action: "mock-pay", orderId: order.provider_order_id })).status, 503);
      Deno.env.delete("RAZORPAY_KEY_ID"); Deno.env.delete("RAZORPAY_MODE"); Deno.env.delete("MAIL_MODE");
      assert.equal((await call(checkout, { action: "start", quantity: 100, amount: 49900 })).status, 503);
      assert.equal((await call(email, { batchId: "batch" })).status, 503);
    });
  } finally {
    globalThis.fetch = originalFetch;
    Deno.serve = originalServe;
    for (const [key, value] of Object.entries(before)) if (value === undefined) Deno.env.delete(key); else Deno.env.set(key, value);
  }
});
