import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

// Runs the real functions against a fake database, Razorpay, and email provider.
Deno.test("refunds and certificate emails", async (test) => {
  const environment = {
    SUPABASE_URL: "https://database.example.test",
    SUPABASE_ANON_KEY: "fixture-anon",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-service-role",
    RAZORPAY_KEY_ID: "rzp_test_fixture",
    RAZORPAY_KEY_SECRET: "fixture-key-secret",
    RAZORPAY_WEBHOOK_SECRET: "fixture-webhook-secret",
    RESEND_API_KEY: "fixture-email-key",
    RESEND_WEBHOOK_SECRET: `whsec_${btoa("fixture-mail-hook")}`,
    EMAIL_FROM: "certificates@mail.example.test",
    SITE_URL: "https://site.example.test/",
  };
  const originalEnvironment = Object.fromEntries(Object.keys(environment).map((key) => [key, Deno.env.get(key)]));
  const originalFetch = globalThis.fetch;
  const originalServe = Deno.serve;
  const handlers = [];
  const background = [];
  const rpcCalls = [];
  const seenEvents = new Set();
  let providerAnswer;
  let providerCalls = [];
  let groups = [];
  const called = (name) => rpcCalls.filter((call) => call.name === name).map((call) => call.input);
  const reset = () => { rpcCalls.length = 0; providerCalls = []; groups = []; };
  const refundId = "11111111-1111-4111-8111-111111111111";
  const emails = (count) => Array.from({ length: count }, (_, index) => ({
    id: `22222222-2222-4222-8222-${String(index).padStart(12, "0")}`, email: `person${index}@example.test`, reply_to: null,
    recipient_name: "<b>Asha</b>", recipient_token: "33333333-3333-4333-8333-333333333333", code: "QRT-1",
    org_name: "Good \"Institute\"\r\nBcc: x@example.test", org_logo_url: "javascript:alert(1)", color: "#ffee00",
  }));

  try {
    for (const [key, value] of Object.entries(environment)) Deno.env.set(key, value);
    Deno.serve = (handler) => { handlers.push(handler); };
    globalThis.EdgeRuntime = { waitUntil: (work) => background.push(work) };
    globalThis.fetch = async (request, options) => {
      const url = new URL(String(request));
      const body = options?.body ? JSON.parse(options.body) : null;
      if (url.pathname === "/auth/v1/user") return Response.json({ id: "caller" });
      if (url.pathname === "/rest/v1/payment_events") {
        if (options.method === "POST") { seenEvents.add(body.event_id); return new Response(null, { status: 201 }); }
        const id = url.searchParams.get("event_id").slice(3);
        return Response.json(seenEvents.has(id) ? [{ event_id: id }] : []);
      }
      if (url.pathname.startsWith("/rest/v1/rpc/")) {
        const name = url.pathname.slice("/rest/v1/rpc/".length);
        rpcCalls.push({ name, input: body, authorization: new Headers(options.headers).get("authorization") });
        if (name === "begin_credit_refund") {
          return body._reason === "not staff"
            ? Response.json({ code: "42501", message: "Support access required" }, { status: 403 })
            : Response.json({ id: refundId, payment_id: "pay_one", amount_paise: 9980, quantity: 20 });
        }
        if (name === "record_credit_refund") return Response.json(body._status);
        if (name === "queue_certificate_emails") return Response.json({ queued: 1 });
        if (name === "claim_certificate_emails") return Response.json(groups.shift() ?? null);
        return new Response(null, { status: 204 });
      }
      if (["api.razorpay.com", "api.resend.com"].includes(url.hostname)) {
        providerCalls.push({ path: url.pathname, body, headers: new Headers(options.headers) });
        return providerAnswer(body);
      }
      throw new Error(`Unexpected request: ${url}`);
    };

    await import("../functions/certificate-refund/index.ts");
    await import("../functions/razorpay-webhook/index.ts");
    await import("../functions/certificate-email/index.ts");
    await import("../functions/email-webhook/index.ts");
    const [refund, paymentWebhook, email, emailWebhook] = handlers;
    const call = (handler, body, headers = { Authorization: "Bearer session" }) =>
      handler(new Request("http://localhost", { method: "POST", headers, body: JSON.stringify(body) }));
    const send = async (body) => { const response = await call(email, body); await Promise.all(background.splice(0)); return response; };

    await test.step("only staff can refund, and the check runs as the caller", async () => {
      assert.equal((await call(refund, {}, {})).status, 401);
      assert.equal((await call(refund, { orderId: "o", quantity: 1, reason: "not staff" })).status, 409);
      assert.equal(rpcCalls[0].authorization, "Bearer session");
      assert.equal(providerCalls.length, 0);
    });

    await test.step("a refund carries its own idempotency key", async () => {
      reset();
      providerAnswer = () => Response.json({ id: "rfnd_1", amount: 9980, status: "pending" });
      assert.deepEqual(await (await call(refund, { orderId: "o", quantity: 20, reason: "Asked" })).json(), { status: "pending", amount: 9980 });
      assert.equal(providerCalls[0].headers.get("x-refund-idempotency"), refundId);
      assert.equal(called("record_credit_refund")[0]._provider_refund_id, "rfnd_1");
      assert.equal("_after_7_days" in called("begin_credit_refund")[0], false);
      await call(refund, { orderId: "o", quantity: 20, reason: "Asked in time", after7Days: true });
      assert.equal(called("begin_credit_refund")[1]._after_7_days, true);
    });

    await test.step("a refusal returns the credits, an unclear answer does not", async () => {
      reset();
      providerAnswer = () => new Response("", { status: 502 });
      assert.equal((await call(refund, { orderId: "o", quantity: 20, reason: "Asked" })).status, 502);
      assert.equal(called("record_credit_refund").length, 0);
      providerAnswer = () => Response.json({ error: { description: "No funds" } }, { status: 400 });
      assert.match((await (await call(refund, { orderId: "o", quantity: 20, reason: "Asked" })).json()).error, /No funds/);
      assert.equal(called("record_credit_refund")[0]._status, "failed");
    });

    await test.step("a repeated refund webhook is handled once", async () => {
      reset();
      const body = JSON.stringify({ event: "refund.processed", payload: { refund: { entity: { id: "rfnd_1", payment_id: "pay_one", amount: 9980, status: "processed", notes: { refund_id: refundId } } } } });
      const deliver = () => paymentWebhook(new Request("http://localhost", { method: "POST", body, headers: {
        "x-razorpay-event-id": "event-1",
        "X-Razorpay-Signature": createHmac("sha256", environment.RAZORPAY_WEBHOOK_SECRET).update(body).digest("hex"),
      } }));
      assert.equal((await deliver()).status, 204);
      assert.equal((await deliver()).status, 204);
      assert.deepEqual(called("record_credit_refund").map((input) => [input._refund_id, input._status]), [[refundId, "processed"]]);
    });

    await test.step("a group is sent in one request, with safe names and links", async () => {
      reset();
      groups = [{ group_id: "group-1", emails: emails(100) }];
      providerAnswer = (body) => Response.json({ data: body.map((_, index) => ({ id: `sent-${index}` })) });
      assert.equal((await send({ batchId: "b" })).status, 200);
      assert.equal(providerCalls.length, 1);
      assert.equal(providerCalls[0].headers.get("idempotency-key"), "group-1");
      const [message] = providerCalls[0].body;
      assert.equal(message.from, "\"Good Institute Bcc: x@example.test via Qertiva\" <certificates@mail.example.test>");
      assert.doesNotMatch(message.subject, /[\r\n]/);
      assert.match(message.html, /https:\/\/site\.example\.test\/c\/33333333/);
      assert.doesNotMatch(message.html, /<b>Asha|javascript:/);
      assert.equal(called("finish_certificate_emails")[0]._results.length, 100);
    });

    await test.step("one refused address does not stop the others", async () => {
      reset();
      groups = [{ group_id: "group-2", emails: emails(3) }];
      providerAnswer = (body) => Array.isArray(body) || body.to[0] === "person1@example.test"
        ? Response.json({ message: "Invalid `to` field" }, { status: 422 }) : Response.json({ id: "sent" });
      await send({ batchId: "b" });
      assert.deepEqual(called("finish_certificate_emails")[0]._results.map((result) => result.provider_id ?? result.detail), ["sent", "Invalid `to` field", "sent"]);
    });

    await test.step("over the sending limit, emails go back to the queue", async () => {
      reset();
      groups = [{ group_id: "group-3", emails: emails(2) }, { group_id: "group-4", emails: emails(2) }];
      providerAnswer = () => Response.json({ name: "daily_quota_exceeded" }, { status: 429 });
      await send({ action: "continue" });
      assert.deepEqual(called("release_certificate_emails"), [{ _group_id: "group-3" }]);
      assert.equal(called("finish_certificate_emails").length, 0);
      assert.equal(called("queue_certificate_emails").length, 0);
    });

    await test.step("a permanent bounce blocks the address, a full mailbox does not", async () => {
      reset();
      const id = emails(1)[0].id;
      const deliver = (type, extra, { key = "fixture-mail-hook", age = 0, tags = { certificate_email: id } } = {}) => {
        const body = JSON.stringify({ type, data: { email_id: "sent-0", tags, ...extra } });
        const time = Math.floor(Date.now() / 1000) - age;
        return emailWebhook(new Request("http://localhost", { method: "POST", body, headers: {
          "svix-id": "message-1", "svix-timestamp": String(time),
          "svix-signature": `v1,${createHmac("sha256", key).update(`message-1.${time}.${body}`).digest("base64")}`,
        } }));
      };
      assert.equal((await deliver("email.delivered", {}, { key: "other" })).status, 401);
      assert.equal((await deliver("email.delivered", {}, { age: 3600 })).status, 401);
      assert.equal((await deliver("email.delivered", {}, { tags: {} })).status, 204);
      assert.equal(rpcCalls.length, 0);
      await deliver("email.bounced", { bounce: { type: "Permanent", message: "Unknown user" } });
      await deliver("email.bounced", { bounce: { type: "Temporary", message: "Mailbox full" } });
      await deliver("email.complained", {});
      assert.deepEqual(called("record_email_event").map((input) => [input._status, input._suppress]), [["bounced", true], ["bounced", false], ["complained", true]]);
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
