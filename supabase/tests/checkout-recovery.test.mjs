import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

Deno.test("checkout starts, confirms, and recovers payments safely", async (test) => {
  const webhookSecret = "fixture-webhook-secret";
  const fakeEnvironment = {
    SUPABASE_URL: "https://database.example.test",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-service-role",
    RAZORPAY_KEY_ID: "rzp_test_fixture",
    RAZORPAY_KEY_SECRET: "fixture-key-secret",
    RAZORPAY_WEBHOOK_SECRET: webhookSecret,
  };
  const originalEnvironment = Object.fromEntries(
    Object.keys(fakeEnvironment).map((key) => [key, Deno.env.get(key)]),
  );
  const originalFetch = globalThis.fetch;
  const originalServe = Deno.serve;
  const handlers = [];
  const orders = [
    { id: "order_captured", owner: "owner", status: "captured" },
    { id: "order_waiting", owner: "owner", status: "authorized" },
    { id: "order_wrongamount", owner: "owner", status: "captured", amount: 100 },
    { id: "order_otherowner", owner: "other-owner", status: "captured" },
  ];
  const credited = new Set();
  const requestedOrders = [];
  const requestedPayments = [];
  let orderCanBeLinked = false;
  const paymentFor = (order) => ({
    id: `pay_${order.id.slice("order_".length)}`,
    order_id: order.id,
    status: order.status,
    amount: order.amount ?? 30000,
    currency: "INR",
  });

  try {
    for (const [key, value] of Object.entries(fakeEnvironment)) Deno.env.set(key, value);
    Deno.serve = (handler) => { handlers.push(handler); };
    globalThis.fetch = async (request, options) => {
      const url = new URL(String(request));
      if (url.pathname === "/auth/v1/user") {
        const token = new Headers(options.headers).get("authorization");
        if (token !== "Bearer owner-session") return Response.json({ message: "Denied" }, { status: 401 });
        return Response.json({ id: "owner", app_metadata: {}, user_metadata: {} });
      }
      if (url.pathname === "/rest/v1/certificate_credit_orders") {
        if (options.method === "PATCH") {
          assert.equal(url.searchParams.get("id"), "eq.local-purchase");
          assert.equal(JSON.parse(options.body).provider_order_id, "order_new");
          return orderCanBeLinked
            ? Response.json({ provider_order_id: "order_new" })
            : Response.json({ code: "PGRST116", message: "Credit order missing" }, { status: 406 });
        }
        const account = url.searchParams.get("account_id");
        const providerOrder = url.searchParams.get("provider_order_id");
        const unpaidOnly = url.searchParams.get("paid_at") === "is.null";
        const selected = orders.filter((order) =>
          (!account || account === `eq.${order.owner}`) &&
          (!providerOrder?.startsWith("eq.") || providerOrder === `eq.${order.id}`) &&
          (!unpaidOnly || !credited.has(order.id))
        );
        return Response.json(selected.map((order) => ({ provider_order_id: order.id, amount_paise: 30000 })));
      }
      const orderPayments = url.pathname.match(/^\/v1\/orders\/([^/]+)\/payments$/);
      if (url.hostname === "api.razorpay.com" && orderPayments) {
        const order = orders.find((candidate) => candidate.id === orderPayments[1]);
        assert.ok(order);
        requestedOrders.push(order.id);
        return Response.json({ items: [paymentFor(order)] });
      }
      const paymentDetails = url.pathname.match(/^\/v1\/payments\/(pay_[a-z\d]+)$/);
      if (url.hostname === "api.razorpay.com" && paymentDetails) {
        const order = orders.find((candidate) => paymentFor(candidate).id === paymentDetails[1]);
        assert.ok(order);
        requestedPayments.push(paymentDetails[1]);
        return Response.json(paymentFor(order));
      }
      if (url.pathname === "/rest/v1/rpc/settle_scan_offer_order" || url.pathname === "/rest/v1/rpc/settle_whatsapp_order") return Response.json(null); // not another kind of order either
      if (url.pathname === "/rest/v1/rpc/create_certificate_credit_order") {
        const input = JSON.parse(options.body);
        assert.equal(input._account_id, "owner");
        assert.equal(input._expected_amount, 30000);
        return Response.json("local-purchase");
      }
      if (url.hostname === "api.razorpay.com" && url.pathname === "/v1/orders") {
        assert.deepEqual(JSON.parse(options.body), {
          amount: 30000,
          currency: "INR",
          receipt: "local-purchase",
          partial_payment: false,
        });
        return Response.json({ id: "order_new", amount: 30000, currency: "INR" });
      }
      if (url.pathname === "/rest/v1/rpc/settle_certificate_credit_order") {
        const input = JSON.parse(options.body);
        assert.equal(input._provider_order_id, "order_captured");
        assert.equal(input._provider_payment_id, "pay_captured");
        assert.equal(input._amount_paise, 30000);
        credited.add(input._provider_order_id);
        return Response.json(150);
      }
      throw new Error(`Unexpected request in checkout test: ${url.pathname}`);
    };

    await import("../functions/certificate-checkout/index.ts");
    await import("../functions/razorpay-webhook/index.ts");
    const [checkout, webhook] = handlers;
    const callCheckout = (body, token = "owner-session") => checkout(new Request("http://localhost", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    }));
    const recover = (token) => callCheckout({ action: "recover" }, token);
    const confirmPayment = (order, overrides = {}) => {
      const payment = paymentFor(order);
      const signature = createHmac("sha256", fakeEnvironment.RAZORPAY_KEY_SECRET)
        .update(`${order.id}|${payment.id}`).digest("hex");
      return callCheckout({ action: "confirm", orderId: order.id, paymentId: payment.id, signature, ...overrides });
    };
    const deliverWebhook = (payment, valid = true) => {
      const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: payment } } });
      const signature = createHmac("sha256", webhookSecret).update(body).digest("hex");
      return webhook(new Request("http://localhost", {
        method: "POST",
        headers: { "X-Razorpay-Signature": valid ? signature : "invalid" },
        body,
      }));
    };

    await test.step("needs a valid session", async () => {
      assert.equal((await recover("invalid")).status, 401);
      assert.equal(requestedOrders.length, 0);
    });

    await test.step("opens checkout only after linking the order", async () => {
      const request = { action: "start", quantity: 100, amount: 30000 };
      const unlinked = await callCheckout(request);
      assert.equal(unlinked.status, 502);
      assert.equal(Object.hasOwn(await unlinked.json(), "orderId"), false);
      orderCanBeLinked = true;
      const linked = await callCheckout(request);
      assert.equal(linked.status, 200);
      assert.deepEqual(await linked.json(), { orderId: "order_new", amount: 30000, keyId: "rzp_test_fixture" });
    });

    await test.step("recovers a capture even when another payment cannot be reconciled", async () => {
      const response = await recover("owner-session");
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { recovered: 1, checkIncomplete: true });
      assert.deepEqual(requestedOrders.sort(), ["order_captured", "order_waiting", "order_wrongamount"]);
      assert.deepEqual([...credited], ["order_captured"]);
    });

    await test.step("confirms only a signed payment for an order owned by the caller", async () => {
      assert.equal((await confirmPayment(orders[0], { signature: "0".repeat(64) })).status, 400);
      assert.equal((await confirmPayment(orders[3])).status, 400);
      assert.deepEqual(requestedPayments, []);

      const pending = await confirmPayment(orders[1]);
      assert.equal(pending.status, 200);
      assert.deepEqual(await pending.json(), { balance: null });

      const captured = await confirmPayment(orders[0]);
      assert.equal(captured.status, 200);
      assert.deepEqual(await captured.json(), { balance: 150 });
      assert.deepEqual(requestedPayments, ["pay_waiting", "pay_captured"]);
      assert.deepEqual([...credited], ["order_captured"]);
    });

    await test.step("ignores payment events from outside Qertiva and rejects invalid signatures", async () => {
      assert.equal((await deliverWebhook(paymentFor(orders[0]), false)).status, 401);
      assert.equal((await deliverWebhook({ ...paymentFor(orders[0]), order_id: "order_external" })).status, 204);
      assert.equal((await deliverWebhook({ ...paymentFor(orders[0]), order_id: null })).status, 204);
      assert.deepEqual([...credited], ["order_captured"]);
    });

    await test.step("accepts a late duplicate webhook and excludes settled orders from recovery", async () => {
      assert.equal((await deliverWebhook(paymentFor(orders[0]))).status, 204);
      assert.equal((await deliverWebhook(paymentFor(orders[0]))).status, 204);
      assert.deepEqual(await (await recover("owner-session")).json(), { recovered: 0, checkIncomplete: true });
      assert.deepEqual([...credited], ["order_captured"]);
    });
  } finally {
    globalThis.fetch = originalFetch;
    Deno.serve = originalServe;
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
});
