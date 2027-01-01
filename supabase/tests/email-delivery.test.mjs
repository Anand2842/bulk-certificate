import assert from "node:assert/strict";
import { certificateMessage } from "../functions/certificate-email/message.ts";
import { issuerMessage } from "../functions/_shared/issuer-message.ts";

const site = "https://site.example";
const item = { id: "33333333-3333-4333-8333-333333333331", email: "a@example.test", reply_to: null, recipient_name: "Asha <b>Rao</b>", recipient_token: "token-1",
  code: "QRT-1", org_name: "Asha Institute", org_logo_url: null, color: null, show_qertiva: true };

Deno.test("every kind of recipient email has its own words, a private link and a way to stop", () => {
  const subjects = new Set();
  for (const kind of ["certificate", "unopened", "share", "ending", "request_declined"]) {
    const message = certificateMessage({ ...item, kind, valid_until: "2027-03-05T18:29:59Z", note: "The register\nsays Rao" }, "mail@example.test", site, "https://api.example");
    subjects.add(message.subject);
    assert.match(message.text, /https:\/\/site\.example\/c\/token-1/);
    assert.match(message.text, /Stop emails from Asha Institute: https:\/\/site\.example\/emails\/33333333-3333-4333-8333-333333333331/);
    assert.equal(message.headers["List-Unsubscribe"], `<https://api.example/functions/v1/email-stop?id=${item.id}>`);
    assert.equal(message.headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
    assert.doesNotMatch(message.html, /<b>Rao/);
    assert.doesNotMatch(message.subject, /Rao/);
  }
  assert.equal(subjects.size, 5);
  assert.match(certificateMessage({ ...item, kind: "ending", valid_until: "2027-03-05T18:29:59Z" }, "m@e.test", site).subject, /5 March 2027/);
  assert.match(certificateMessage({ ...item, kind: "request_declined", note: "The register\nsays Rao" }, "m@e.test", site).text, /They wrote: The register says Rao/);
});

Deno.test("a copy, a verified sender and no Qertiva name from Growth upwards", () => {
  const message = certificateMessage({ ...item, cc: "office@example.test", sender: "office@asha.in", show_qertiva: false }, "mail@example.test", site);
  assert.deepEqual(message.cc, ["office@example.test"]);
  assert.deepEqual(message.headers, { "List-Unsubscribe": `<${site}/emails/${item.id}>` }); // no button the office could press for the recipient
  assert.equal(message.from, '"Asha Institute" <office@asha.in>');
  assert.doesNotMatch(message.html + message.text + message.from, /qertiva/i);
});

Deno.test("emails to the issuer carry numbers and codes, never a person's details", () => {
  for (const kind of ["lead", "ending", "monthly_report", "scan_spike", "scan_drop", "delivery_problem", "correction_request", "offer_removed", "offer_approved", "email_suspended", "sender_stopped", "batch_copy"]) {
    const message = issuerMessage({ id: item.id, email: "owner@example.test", org_name: "Asha Institute", kind, data: { headline: "Tally\r\nBcc: x", name: "Secret Person", phone: "9999999999" } }, "mail@example.test", site);
    assert.doesNotMatch(message.subject, /[\r\n]/);
    assert.doesNotMatch(message.html + message.text, /Secret Person|9999999999|undefined|NaN/);
    assert.match(message.text, /\/dashboard/);
  }
});

Deno.test("the monthly report: three numbers that each say what to do, the path, and one action", () => {
  const report = (data) => issuerMessage({ id: item.id, email: "owner@example.test", org_name: "Asha Institute", kind: "monthly_report", data: { month: "December 2026", issued: 1200, delivered: 1100, opened: 700, shared: 200, checked: 400, scans: 900, shares: 260, leads: 14, admitted: 5, action: "Do this next: contact the 3 people who asked and have not been contacted yet.", ...data } }, "mail@example.test", site);
  const withOffers = report({ offers: true }), without = report({ offers: false, delivered: 0 });
  assert.equal(withOffers.subject, "Your certificates in December 2026");
  for (const { html } of [withOffers, without]) assert.equal(html.match(/font-size:28px/g).length, 3);
  for (const text of [/Enquiries: 14\nPeople who asked/, /Admissions: 5\nEnquiries you marked/, /Scans: 900\nTimes/, /Of the 1,200 certificates you issued: 1,100 arrived, 700 opened, 200 shared and 400 scanned\./]) assert.match(withOffers.text, text);
  for (const text of [/Issued: 1,200\n/, /Shares: 260\n/, /issued: 700 opened, 200 shared and 400 scanned\./]) assert.match(without.text, text);
  assert.doesNotMatch(without.text, /Enquiries|Admissions|arrived/);
  for (const { text, html, tags } of [withOffers, without]) {
    assert.equal(text.match(/Do this next/g).length, 1);
    assert.ok(text.includes(`/dashboard?view=reports&email=${item.id}`)); // pressing it counts as opened
    assert.match(html, /Do this next/);
    assert.deepEqual(tags, [{ name: "issuer_email", value: item.id }]); // how the email service's own report of an open finds its way back
  }
  assert.doesNotMatch(report({ issued: 0 }).text, /Of the/);
});

Deno.test("the scheduled worker and the sender function", async (test) => {
  const environment = { SUPABASE_URL: "https://database.example.test", SUPABASE_ANON_KEY: "a", SUPABASE_SERVICE_ROLE_KEY: "s", MAIL_MODE: "test", SITE_URL: site, SCHEDULE_SECRET: "schedule-secret" };
  const before = Object.fromEntries(Object.keys(environment).map((key) => [key, Deno.env.get(key)]));
  const originalFetch = globalThis.fetch;
  const originalServe = Deno.serve;
  const handlers = [];
  const background = [];
  const calls = [];
  let answers = {};
  let provider = null;
  let sender = null;
  try {
    for (const [key, value] of Object.entries(environment)) Deno.env.set(key, value);
    Deno.serve = (handler) => { handlers.push(handler); };
    globalThis.EdgeRuntime = { waitUntil: (work) => { background.push(work); } };
    globalThis.fetch = async (request, options = {}) => {
      const url = new URL(String(request));
      if (url.hostname === "api.resend.com") return provider(url, options);
      assert.equal(url.hostname, "database.example.test");
      if (url.pathname === "/auth/v1/user") return Response.json({ id: "owner", email: "owner@example.test", app_metadata: {}, user_metadata: {} });
      const name = url.pathname.split("/").at(-1);
      const input = options.body ? JSON.parse(options.body) : {};
      calls.push({ name, input });
      if (name === "save_email_sender") { sender = { organization_id: input._organization_id, domain: input._domain, local_part: input._local_part, provider_id: input._provider_id, status: input._status, records: input._records }; return Response.json(null); }
      if (name === "find_email_sender") return Response.json(sender);
      if (name === "test_messages") return new Response(null, { status: 201 });
      const answer = answers[name];
      return typeof answer === "function" ? answer(input) : Response.json(answer ?? null);
    };
    await import("../functions/scheduled-work/index.ts");
    await import("../functions/email-sender/index.ts");
    const [scheduled, ownSender] = handlers;
    const run = (secret) => scheduled(new Request("https://f.test", { method: "POST", headers: { Authorization: `Bearer ${secret}` } }));

    await test.step("only the schedule can start the work, and one failure does not stop the rest", async () => {
      assert.equal((await run("wrong")).status, 401);
      assert.equal(calls.length, 0);
      const group = { group_id: "g", emails: [item] };
      answers = { queue_recipient_reminders: () => Response.json({ message: "broken" }, { status: 500 }), claim_certificate_emails: () => Response.json(calls.filter(({ name }) => name === "claim_certificate_emails").length === 1 ? group : null) };
      assert.equal((await (await run("schedule-secret")).json()).queue_recipient_reminders, "failed");
      await Promise.all(background);
      assert.equal(calls.find(({ name }) => name === "finish_certificate_emails").input._results[0].provider_id, `test-g-0`);
      assert.ok(calls.some(({ name }) => name === "claim_issuer_emails"));
    });

    await test.step("an address that stopped working is marked, and its emails go from ours", async () => {
      Deno.env.delete("MAIL_MODE"); Deno.env.set("RESEND_API_KEY", "fixture"); Deno.env.set("EMAIL_FROM", "mail@example.test");
      const sent = [];
      provider = (url, options) => {
        const messages = [JSON.parse(options.body)].flat();
        sent.push([options.headers["Idempotency-Key"], messages.map(({ from }) => from.match(/<(.+)>/)[1]).join()]);
        return messages.some(({ from }) => from.includes("broken.in")) ? Response.json({ name: "validation_error", message: "The broken.in domain is not verified" }, { status: 403 }) : Response.json({ id: "sent" });
      };
      calls.length = 0; background.length = 0;
      const group = { group_id: "g2", emails: [{ ...item, id: "1", sender: "office@broken.in" }, { ...item, id: "2" }, { ...item, id: "3", sender: "office@broken.in" }, { ...item, id: "4", sender: "office@fine.in" }] };
      answers = { claim_certificate_emails: () => Response.json(calls.filter(({ name }) => name === "claim_certificate_emails").length === 1 ? group : null) };
      await run("schedule-secret"); await Promise.all(background);
      assert.deepEqual(calls.find(({ name }) => name === "finish_certificate_emails").input._results.map(({ id, provider_id }) => [id, provider_id]), ["1", "2", "3", "4"].map((id) => [id, "sent"]));
      assert.deepEqual(calls.filter(({ name }) => name === "update_email_sender").map(({ input }) => input), [{ _domain: "broken.in", _status: "failed" }]);
      assert.deepEqual(sent.slice(1), [["1", "office@broken.in"], ["1-ours", "mail@example.test"], ["2", "mail@example.test"], ["3-ours", "mail@example.test"], ["4", "office@fine.in"]], "the broken address is tried once, and nobody else's email changes");
      Deno.env.set("MAIL_MODE", "test"); Deno.env.delete("RESEND_API_KEY"); Deno.env.delete("EMAIL_FROM");
    });

    await test.step("while the email service is down, a group keeps its place and its key", async () => {
      Deno.env.delete("MAIL_MODE"); Deno.env.set("RESEND_API_KEY", "fixture"); Deno.env.set("EMAIL_FROM", "mail@example.test");
      const keys = [];
      let down = true;
      provider = (url, options) => { keys.push(options.headers["Idempotency-Key"]); return down ? Response.json({ name: "down" }, { status: 503 }) : Response.json({ data: [{ id: "sent" }] }); };
      calls.length = 0; background.length = 0;
      const group = { group_id: "g3", emails: [item] };
      answers = { claim_certificate_emails: group };
      await run("schedule-secret"); await Promise.all(background);
      assert.ok(!calls.some(({ name }) => /^(finish|release)_certificate_emails$/.test(name)), "nothing is marked sent, failed or new");
      down = false;
      answers = { claim_certificate_emails: () => Response.json(calls.some(({ name }) => name === "finish_certificate_emails") ? null : group) };
      await run("schedule-secret"); await Promise.all(background);
      assert.deepEqual(keys, ["g3", "g3"]);
      assert.equal(calls.find(({ name }) => name === "finish_certificate_emails").input._results[0].provider_id, "sent");
      Deno.env.set("MAIL_MODE", "test"); Deno.env.delete("RESEND_API_KEY"); Deno.env.delete("EMAIL_FROM");
    });

    const call = async (body) => { const response = await ownSender(new Request("https://f.test", { method: "POST", headers: { Authorization: "Bearer s" }, body: JSON.stringify({ organizationId: "org-1", ...body }) })); return { http: response.status, ...(await response.json()) }; };
    await test.step("a domain is added, checked, then tested", async () => {
      answers = {};
      assert.equal((await call({ action: "add", domain: "not a domain", localPart: "office" })).http, 400);
      for (const domain of ["asha.in", "asha.co.in", "asha.edu.in", "asha.com"]) {
        const refused = await call({ action: "add", domain, localPart: "office" });
        assert.equal(refused.http, 400); assert.match(refused.error, new RegExp(`office@mail\\.${domain}`), "says what to type");
      }
      const added = await call({ action: "add", domain: "Mail.Asha.co.in", localPart: "office" });
      assert.equal(added.http, 200, added.error); assert.equal(added.records.length, 3);
      assert.equal((await call({ action: "test" })).http, 409);
      const checked = await call({ action: "check" });
      assert.equal(checked.records.length, 3); assert.equal(sender.status, "verified");
      assert.equal((await call({ action: "test" })).http, 200);
      assert.equal(calls.filter(({ name }) => name === "save_email_sender").at(-1).input._tested, true);
    });
    await test.step("records that are wrong are not verified, and a refusal from the database is final", async () => {
      sender = null;
      await call({ action: "add", domain: "mail.failing.in", localPart: "office" });
      assert.equal((await call({ action: "check" })).status, "failed"); assert.equal((await call({ action: "test" })).http, 409);
      sender = null;
      answers = { require_email_sender: () => Response.json({ code: "PT403", message: "Growth plan" }, { status: 403 }) };
      assert.deepEqual(await call({ action: "add", domain: "mail.asha.in", localPart: "office" }), { http: 403, error: "Growth plan" });
      assert.equal(sender, null);
      answers = {};
      sender = { organization_id: "org-2", domain: "mail.asha.in" };
      assert.equal((await call({ action: "add", domain: "mail.asha.in", localPart: "office" })).http, 409);
      assert.equal((await call({ action: "check" })).http, 404);
    });
  } finally {
    globalThis.fetch = originalFetch; Deno.serve = originalServe;
    for (const [key, value] of Object.entries(before)) if (value === undefined) Deno.env.delete(key); else Deno.env.set(key, value);
  }
});
