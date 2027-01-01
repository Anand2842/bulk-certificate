import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Navigate, useSearchParams } from "react-router-dom";
import { Search } from "lucide-react";
import { FeedbackPanel } from "@/components/Feedback";
import { FreeCodesPanel, OutreachPanel, SwitchesPanel, OfferQueue, TestMessages } from "@/components/SupportPanels";
import { ChangeForm, List, Loading, Panel, Problem, selectStyle } from "@/components/support-ui";
import { EmailCertificate } from "@/components/CertificateLifecycleDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { certificateEmailEnabled, emailStatusLabel } from "@/lib/certificate-email";
import { useFeatures } from "@/lib/features";
import { whatsAppStatusLabel } from "@/lib/certificate-whatsapp";
import { WhatsAppCertificate } from "@/components/WhatsAppDelivery";
import { receiptNumber, type CreditOrder } from "@/lib/credit-orders";
import { callFunction } from "@/lib/edge-function";
import { formatRupees } from "@/lib/pricing";
import { errorMessage } from "@/lib/utils";

type OrganisationView = {
  id: string; name: string; created_at: string;
  owner: { email: string | null; confirmed: boolean; last_sign_in_at: string | null };
  usage: { allowance_key: string | null; state: string; review_reason: string | null; yearly_limit: number; used: number; remaining: number; resets_at: string | null };
  paid_left: number;
  plan: string;
  plan_set: boolean;
  orders: CreditOrder[];
  batches: { id: string; name: string; total_count: number; status: string; created_at: string; emails_delivered: number; emails_failed: number }[];
  print_orders: { id: string; event_name: string; status: string; quantity: number; created_at: string }[];
  entries: { id: number; reason: string; free_change: number; paid_change: number; created_at: string }[];
  actions: { id: string; action: string; detail: Record<string, unknown>; reason: string; created_at: string; actor: string | null }[];
};
type CertificateView = {
  kind: "certificate" | "print"; id: string; organization_id: string; serial_number: string; verification_token: string;
  recipient_name: string; recipient_email?: string | null; status: string; issued_at: string; scans: number;
  emails: { id: string; email: string; status: string; detail: string | null; created_at: string }[];
  history: { id: string; action: string; reason: string; occurred_at: string; replacement: string | null }[];
};
type Scoreboard = Record<"days" | "certificates" | "print_certificates" | "batches" | "scans" | "unknown_codes" | "views" | "downloads" | "shares"
  | "payments" | "revenue_paise" | "refunded_paise" | "unpaid_checkouts" | "emails_sent" | "emails_delivered" | "emails_bounced" | "waiting_for_review", number>
  & { phone_check: boolean; funnel: Record<"signed_up" | "confirmed" | "issued" | "batched" | "scanned" | "paid", number> };

const when = (value: string | null) => value ? new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "Never";
const number = (value: number) => value.toLocaleString("en-IN");
/** The Refund Policy counts 7 days from the purchase to the customer's request. After that begin_credit_refund() needs support to confirm. */
const refundsEnd = (paidAt: string) => new Date(new Date(paidAt).getTime() + 7 * 86_400_000);
const words = (value: string) => value.replace(/_/g, " ");

const Support = () => {
  const access = useQuery({
    queryKey: ["support-access"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("am_i_support");
      if (error) throw error;
      return data;
    },
  });
  const [params, setParams] = useSearchParams();
  const organisation = params.get("org");
  const code = params.get("code");
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const results = useQuery({
    queryKey: ["support-search", submitted],
    enabled: submitted.length >= 3,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("support_search", { _query: submitted });
      if (error) throw error;
      return data;
    },
  });

  if (access.isPending) return <p role="status" className="p-8 text-sm text-muted-foreground">Checking access…</p>;
  if (!access.data) return <Navigate to="/dashboard" replace />;

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-7 sm:px-7 sm:py-9">
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Support</h1>
      <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); setSubmitted(query.trim()); setParams({}); }}>
        <Label htmlFor="support-query">Organisation, owner’s email, certificate code or payment ID</Label>
        <div className="flex gap-2">
          <Input id="support-query" type="search" minLength={3} required value={query} onChange={(event) => setQuery(event.target.value)} className="bg-card" />
          <Button type="submit"><Search /> Find</Button>
        </div>
      </form>
      {code ? <CertificatePanel key={code} code={code} onOrganisation={(org) => setParams({ org })} />
        : organisation ? <OrganisationPanel key={organisation} id={organisation} onCertificate={(next) => setParams({ org: organisation, code: next })} />
        : submitted ? (
          <Panel title="Results">
            {results.isPending ? <Loading /> : results.isError ? <Problem error={results.error} /> : !results.data.length ? <p className="text-sm">Nothing found for “{submitted}”.</p> : (
              <ul className="divide-y text-sm">
                {results.data.map((row) => {
                  const certificateCode = row.matched.match(/^(?:Certificate|Printed certificate) (.+)$/)?.[1];
                  return (
                    <li key={row.organization_id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0"><p className="break-words font-semibold">{row.name}</p><p className="break-all text-muted-foreground">{row.owner_email} · {row.matched}</p></div>
                      <span className="flex gap-2">
                        {certificateCode && <Button size="sm" onClick={() => setParams({ code: certificateCode })}>Open certificate</Button>}
                        <Button size="sm" variant="outline" onClick={() => setParams({ org: row.organization_id })}>Open organisation</Button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        ) : <><ReviewQueue onOpen={(org) => setParams({ org })} /><OfferQueue onOpen={(org) => setParams({ org })} /><ScoreboardPanel /><FreeCodesPanel /><SwitchesPanel /><OutreachPanel /><FeedbackPanel /><TestMessages /></>}
    </div>
  );
};

const Facts = ({ items }: { items: [string, ReactNode][] }) => (
  <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
    {items.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-muted-foreground">{label}</dt><dd className="break-words font-semibold tabular-nums">{value}</dd></div>)}
  </dl>
);

function OrganisationPanel({ id, onCertificate }: { id: string; onCertificate: (code: string) => void }) {
  const organisation = useQuery({
    queryKey: ["support-organisation", id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("support_organization", { _organization_id: id });
      if (error) throw error;
      return data as unknown as OrganisationView | null;
    },
  });
  const [code, setCode] = useState("");
  if (organisation.isPending) return <Loading />;
  if (organisation.isError) return <Problem error={organisation.error} />;
  if (!organisation.data) return <p>Organisation not found.</p>;
  const { name, created_at, owner, usage, paid_left, plan, plan_set, orders, batches, print_orders, entries, actions } = organisation.data;

  return (
    <>
      <Panel title={name}>
        <Facts items={[["Owner", owner.email ?? "—"], ["Email confirmed", owner.confirmed ? "Yes" : "No"], ["Last sign-in", when(owner.last_sign_in_at)], ["Created", when(created_at)],
          ["Free this year", `${number(usage.used)} of ${number(usage.yearly_limit)}`], ["Bought credits", number(paid_left)], ["Plan", `${words(plan)}${plan_set ? " (set by support)" : ""}`], ["Allowance", words(usage.state) + (usage.review_reason ? ` (${words(usage.review_reason)})` : "")], ["Resets", when(usage.resets_at)]]} />
        <form className="flex gap-2 border-t pt-3" onSubmit={(event) => { event.preventDefault(); onCertificate(code.trim()); }}>
          <Input aria-label="Certificate code" placeholder="Certificate code" required value={code} onChange={(event) => setCode(event.target.value)} />
          <Button type="submit" variant="outline">Open certificate</Button>
        </form>
      </Panel>
      <Panel title="Change the allowance">
        <ChangeForm label="Apply" onSubmit={async (reason, requestId, form) => {
          const { error } = await supabase.rpc("support_adjust", { _organization_id: id, _kind: String(form.get("kind")), _change: Number(form.get("change")), _reason: reason, _request_id: requestId });
          if (error) throw error;
          return "Allowance changed.";
        }}>
          <select name="kind" aria-label="What to change" className={selectStyle}><option value="free">Free this year</option><option value="paid">Bought credits</option></select>
          <Input name="change" type="number" required min={-10000} max={10000} step={1} aria-label="Change, minus to take away" placeholder="+50 or -50" className="w-32" />
        </ChangeForm>
        <ChangeForm label="Save" onSubmit={async (reason, _requestId, form) => {
          const { error } = await supabase.rpc("support_set_review", { _organization_id: id, _status: String(form.get("status")), _reason: reason });
          if (error) throw error;
          return "Saved.";
        }}>
          <select name="status" aria-label="Free allowance check" className={selectStyle}><option value="cleared">Clear for full use</option><option value="held">Hold free certificates</option></select>
        </ChangeForm>
      </Panel>
      <Panel title="Change the plan">
        <p className="text-sm text-muted-foreground">The plan follows the largest pack bought. Set it here for an Enterprise contract. It covers all of this owner’s organisations.</p>
        <ChangeForm label="Set plan" onSubmit={async (reason, requestId, form) => {
          const { error } = await supabase.rpc("support_set_plan", { _organization_id: id, _plan: String(form.get("plan")) || null, _reason: reason, _request_id: requestId });
          if (error) throw error;
          return "Plan saved.";
        }}>
          <select name="plan" aria-label="Plan" className={selectStyle}><option value="">From purchases</option><option value="growth">Growth</option><option value="institute">Institute</option><option value="enterprise">Enterprise</option></select>
        </ChangeForm>
      </Panel>
      <Panel title="Offers, email and testing">
        <ChangeForm label="Apply" onSubmit={async (reason, _requestId, form) => {
          const change = String(form.get("change"));
          const { error } = change === "resume" ? await supabase.rpc("support_resume_email", { _organization_id: id, _reason: reason })
            : change === "unblock" ? await supabase.rpc("support_unblock_offers", { _organization_id: id, _reason: reason })
            : await supabase.rpc("support_set_test_organization", { _organization_id: id, _on: change === "test", _reason: reason });
          if (error) throw error;
          return "Saved.";
        }}>
          <select name="change" aria-label="What to change" className={selectStyle}><option value="resume">Start sending email again</option><option value="unblock">Allow offers again</option><option value="test">Mark as a test organisation</option><option value="real">Mark as a real organisation</option></select>
        </ChangeForm>
      </Panel>
      <OfferQueue organizationId={id} />
      <Panel title="Payments">
        <List empty="No payments.">{orders.map((order) => <OrderItem key={order.id} order={order} />)}</List>
      </Panel>
      <Panel title="Batches">
        <List empty="No batches.">{[
          ...batches.map((batch) => <li key={batch.id} className="py-2"><span className="font-semibold">{batch.name}</span> · {number(batch.total_count)} · {batch.status} · {when(batch.created_at)}{batch.emails_delivered + batch.emails_failed > 0 && ` · ${number(batch.emails_delivered)} emails delivered, ${number(batch.emails_failed)} failed`}</li>),
          ...print_orders.map((order) => <li key={order.id} className="py-2"><span className="font-semibold">{order.event_name}</span> · Print Desk · {number(order.quantity)} · {words(order.status)} · {when(order.created_at)}</li>),
        ]}</List>
      </Panel>
      <Panel title="Balance history">
        <List empty="No changes.">{entries.map((entry) => <li key={entry.id} className="py-2">{when(entry.created_at)} · {words(entry.reason)}{entry.free_change ? ` · free ${entry.free_change > 0 ? "+" : ""}${number(entry.free_change)}` : ""}{entry.paid_change ? ` · bought ${entry.paid_change > 0 ? "+" : ""}${number(entry.paid_change)}` : ""}</li>)}</List>
      </Panel>
      <Panel title="Clear test certificates">
        <p className="text-sm text-muted-foreground">For test organisations only. It deletes every batch, certificate and print order, and their QR codes stop working. Designs and credits stay. Mark the organisation as a test before it issues anything, or it is refused. This cannot be undone.</p>
        <ChangeForm danger label="Clear test certificates" onSubmit={async (reason, requestId, form) => {
          if (String(form.get("confirm")).trim() !== name.trim()) throw new Error("Type the organisation’s name exactly as shown to clear it.");
          const { error } = await supabase.rpc("support_clear_test_data", { _organization_id: id, _reason: reason, _request_id: requestId });
          if (error) throw error;
          return "Test certificates cleared.";
        }}><Input name="confirm" aria-label={`Type ${name} to clear it`} placeholder="Organisation name" required className="w-56" /></ChangeForm>
      </Panel>
      <Panel title="Close this account">
        <p className="text-sm text-muted-foreground">Use this when the owner asks for their account to be deleted. It removes the owner’s sign-in and contact details, and every recipient’s email address and phone number, from all of their organisations. Issued certificates keep working. Unused credits are lost, so refund them first. This cannot be undone.</p>
        <ChangeForm danger label="Close account" onSubmit={async (reason, requestId, form) => {
          if (String(form.get("confirm")).trim() !== name.trim()) throw new Error("Type the organisation’s name exactly as shown to close the account.");
          const { error } = await supabase.rpc("support_close_account", { _organization_id: id, _reason: reason, _request_id: requestId });
          if (error) throw error;
          return "Account closed. Its certificates still verify.";
        }}><Input name="confirm" aria-label={`Type ${name} to confirm`} placeholder="Organisation name" required className="w-56" /></ChangeForm>
      </Panel>
      <Panel title="Support actions">
        <List empty="No support actions.">{actions.map((action) => <li key={action.id} className="py-2"><span className="font-semibold">{words(action.action)}</span> · {action.reason}<span className="block break-all text-xs text-muted-foreground">{when(action.created_at)} · {action.actor ?? "Former staff"} · {Object.entries(action.detail).map(([key, value]) => `${words(key)} ${String(value)}`).join(", ")}</span></li>)}</List>
      </Panel>
    </>
  );
}

function OrderItem({ order }: { order: CreditOrder }) {
  const refunded = order.refunds.filter(({ status }) => status !== "failed").reduce((sum, { quantity }) => sum + quantity, 0);
  const pending = order.refunds.find(({ status }) => status === "pending");
  const end = refundsEnd(order.paid_at ?? order.created_at), closed = end < new Date();
  return (
    <li className="space-y-2 py-3">
      <p><span className="font-semibold">{number(order.quantity)} credits · {formatRupees(order.amount_paise)}</span> · {order.paid_at ? `Paid ${when(order.paid_at)} · ${receiptNumber(order)}` : `Not paid · started ${when(order.created_at)}`}{order.coupon_code && ` · ${order.coupon_code}`}</p>
      {order.payment_id && <p className="break-all text-muted-foreground">{order.payment_id}</p>}
      {order.problem && <p className="text-destructive">{order.problem}</p>}
      {order.refunds.map((refund) => <p key={refund.id}>Refund {formatRupees(refund.amount_paise)} for {number(refund.quantity)} credits · {refund.status} · {when(refund.created_at)}</p>)}
      {order.paid_at && !pending && refunded < order.quantity && <p className="text-muted-foreground">Refund requests {closed ? "closed on" : "accepted until"} {when(end.toISOString())}. Only unused credits from this payment.</p>}
      {order.paid_at && (pending || refunded < order.quantity) && (
        <ChangeForm danger label={pending ? "Check refund" : "Refund"} onSubmit={async (reason, _requestId, form) => {
          const result = await callFunction<{ status: string; amount: number }>("certificate-refund", {
            orderId: order.id, quantity: pending?.quantity ?? Number(form.get("quantity")), reason, after7Days: form.has("after-7-days"),
          }, "Could not refund this payment.");
          return `${formatRupees(result.amount)} ${result.status === "processed" ? "refunded" : "refund started. Razorpay will confirm it"}.`;
        }}>
          {!pending && <Input name="quantity" type="number" min={1} max={order.quantity - refunded} step={1} required defaultValue={order.quantity - refunded} aria-label="Unused credits to refund" className="w-28" />}
          {!pending && closed && <label className="flex items-center gap-2"><input type="checkbox" name="after-7-days" required /> They asked before then, or the fault was ours</label>}
        </ChangeForm>
      )}
    </li>
  );
}

function CertificatePanel({ code, onOrganisation }: { code: string; onOrganisation: (id: string) => void }) {
  const certificate = useQuery({
    queryKey: ["support-certificate", code],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("support_certificate", { _code: code });
      if (error) throw error;
      return data as unknown as CertificateView | null;
    },
  });
  const certificateId = certificate.data?.id;
  const { whatsapp } = useFeatures();
  const whatsApp = useQuery({
    queryKey: ["support-whatsapp", certificateId],
    enabled: Boolean(whatsapp && certificateId),
    queryFn: async () => {
      const { data, error } = await supabase.from("certificate_whatsapp").select("id, phone, status, detail, created_at")
        .eq("certificate_id", certificateId!).order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
  if (certificate.isPending) return <Loading />;
  if (certificate.isError) return <Problem error={certificate.error} />;
  if (!certificate.data) return <Panel title="Not found"><p className="text-sm">No certificate has the code {code}.</p></Panel>;
  const view = certificate.data;
  return (
    <>
      <Panel title={view.recipient_name || view.serial_number}>
        <Facts items={[["Code", view.serial_number], ["Status", view.status], ["Issued", when(view.issued_at)], ["Scans", number(view.scans)], ["Email", view.recipient_email ?? "—"]]} />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => onOrganisation(view.organization_id)}>Open organisation</Button>
          <Button variant="outline" size="sm" asChild><a href={`/verify/${view.verification_token}`} target="_blank" rel="noopener noreferrer">Open verification page</a></Button>
        </div>
      </Panel>
      {view.kind === "certificate" ? (
        <Panel title="Change this certificate">
          {view.status === "active" && (
            <ChangeForm label="Correct name" onSubmit={async (reason, requestId, form) => {
              const { error } = await supabase.rpc("support_manage_certificate", { _certificate_id: view.id, _action: "correct", _reason: reason, _request_id: requestId, _recipient_name: String(form.get("name")) });
              if (error) throw error;
              return "Corrected. The code and QR code are the same. Email it to the recipient again.";
            }}><Input name="name" aria-label="Correct name" required defaultValue={view.recipient_name} className="w-64" /></ChangeForm>
          )}
          {view.status !== "reissued" && (
            <ChangeForm label="Reissue" onSubmit={async (reason, requestId, form) => {
              const { error } = await supabase.rpc("support_manage_certificate", { _certificate_id: view.id, _action: "reissue", _reason: reason, _request_id: requestId, _recipient_name: String(form.get("name")) });
              if (error) throw error;
              return "Reissued. It used one certificate from the customer's balance.";
            }}><Input name="name" aria-label="Recipient name" required defaultValue={view.recipient_name} className="w-64" /></ChangeForm>
          )}
          {view.status === "active" && (
            <ChangeForm danger label="Revoke" onSubmit={async (reason, requestId) => {
              const { error } = await supabase.rpc("support_manage_certificate", { _certificate_id: view.id, _action: "revoke", _reason: reason, _request_id: requestId });
              if (error) throw error;
              return "Revoked.";
            }} />
          )}
          {view.status === "active" && certificateEmailEnabled && <EmailCertificate certificate={view} onSent={() => void certificate.refetch()} />}
          {view.status === "active" && whatsapp && whatsApp.data && <WhatsAppCertificate certificate={{ id: view.id, recipient_phone: whatsApp.data[0]?.phone }} onSent={() => void whatsApp.refetch()} />}
        </Panel>
      ) : <Panel title="Change this certificate"><p className="text-sm text-muted-foreground">Printed certificates are changed by the customer in Print Desk.</p></Panel>}
      <Panel title="Emails"><List empty="No emails sent.">{view.emails.map((email) => <li key={email.id} className="break-words py-2">{emailStatusLabel[email.status]} · {email.email} · {when(email.created_at)}{email.detail && ` · ${email.detail}`}</li>)}</List></Panel>
      {whatsapp && <Panel title="WhatsApp">{whatsApp.isPending ? <Loading /> : whatsApp.isError ? <Problem error={whatsApp.error} /> : <List empty="No messages sent.">{whatsApp.data.map((message) => <li key={message.id} className="break-words py-2">{whatsAppStatusLabel[message.status]} · {message.phone} · {when(message.created_at)}{message.detail && ` · ${message.detail}`}</li>)}</List>}</Panel>}
      <Panel title="History"><List empty="No changes.">{view.history.map((event) => <li key={event.id} className="break-words py-2"><span className="font-semibold">{words(event.action)}</span> · {event.reason} · {when(event.occurred_at)}{event.replacement && ` · replacement ${event.replacement}`}</li>)}</List></Panel>
    </>
  );
}

function ReviewQueue({ onOpen }: { onOpen: (id: string) => void }) {
  const queue = useQuery({
    queryKey: ["support-reviews"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("support_review_queue");
      if (error) throw error;
      return data;
    },
  });
  return (
    <Panel title="Accounts to check">
      {queue.isPending ? <Loading /> : queue.isError ? <Problem error={queue.error} /> : (
        <List empty="Nothing is waiting.">{queue.data.map((row) => (
          <li key={row.organization_id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <div className="min-w-0"><p className="break-words font-semibold">{row.name}</p><p className="break-all text-muted-foreground">{row.owner_email} · {words(row.status)} · {words(row.review_reason ?? "")} · {number(row.used)} used</p></div>
            <Button size="sm" variant="outline" onClick={() => onOpen(row.organization_id)}>Open</Button>
          </li>
        ))}</List>
      )}
    </Panel>
  );
}

function ScoreboardPanel() {
  const [days, setDays] = useState(30);
  const board = useQuery({
    queryKey: ["support-scoreboard", days],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("support_scoreboard", { _days: days });
      if (error) throw error;
      return data as unknown as Scoreboard;
    },
  });
  const reports = useQuery({
    queryKey: ["support-report-emails", days],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("support_report_emails", { _days: days });
      if (error) throw error;
      return data as unknown as { sent: number; opened: number };
    },
  });
  const funnel: [keyof Scoreboard["funnel"], string][] = [["signed_up", "Signed up"], ["confirmed", "Confirmed email"], ["issued", "Issued a certificate"], ["batched", "Issued a batch"], ["scanned", "Had a scan"], ["paid", "Paid"]];
  return (
    <Panel title="Scoreboard">
      <label className="flex items-center gap-2 text-sm">Range
        <select value={days} onChange={(event) => setDays(Number(event.target.value))} className={selectStyle}>{[1, 7, 30, 90, 365].map((value) => <option key={value} value={value}>{value === 1 ? "Last day" : `Last ${value} days`}</option>)}</select>
      </label>
      {board.isPending ? <Loading /> : board.isError ? <Problem error={board.error} /> : (
        <>
          <table className="w-full text-sm">
            <caption className="pb-1 text-left text-muted-foreground">People who signed up in this range, and how far they have got</caption>
            <thead className="text-xs text-muted-foreground"><tr><th scope="col" className="py-1 text-left">Step</th><th scope="col" className="py-1 text-right">People</th><th scope="col" className="py-1 text-right">Of sign-ups</th></tr></thead>
            <tbody className="divide-y">{funnel.map(([key, label]) => (
              <tr key={key}><th scope="row" className="py-1.5 text-left font-medium">{label}</th><td className="text-right tabular-nums">{number(board.data.funnel[key])}</td><td className="text-right tabular-nums">{board.data.funnel.signed_up ? `${Math.round(board.data.funnel[key] / board.data.funnel.signed_up * 100)}%` : "—"}</td></tr>
            ))}</tbody>
          </table>
          <p className="border-t pt-3 text-sm text-muted-foreground">Test organisations are left out, except in payments, revenue, refunds and checkouts.</p>
          <div><Facts items={[
            ["Certificates", number(board.data.certificates)], ["Printed certificates", number(board.data.print_certificates)], ["Batches", number(board.data.batches)], ["Scans", number(board.data.scans)],
            ["Unknown codes scanned", number(board.data.unknown_codes)], ["Opened by recipients", number(board.data.views)], ["Downloads", number(board.data.downloads)], ["Shares", number(board.data.shares)],
            ["Payments", number(board.data.payments)], ["Revenue", formatRupees(board.data.revenue_paise)], ["Refunded", formatRupees(board.data.refunded_paise)], ["Unpaid checkouts", number(board.data.unpaid_checkouts)],
            ["Emails sent", number(board.data.emails_sent)], ["Emails delivered", number(board.data.emails_delivered)], ["Emails bounced", number(board.data.emails_bounced)], ["Issuer reports sent", reports.data ? number(reports.data.sent) : "—"], ["Issuer reports opened", reports.data ? number(reports.data.opened) : "—"], ["Phone check", board.data.phone_check ? "On" : "Off"],
          ]} /></div>
          <div className="border-t pt-3">
            <ChangeForm label={board.data.phone_check ? "Turn phone check off" : "Turn phone check on"} onSubmit={async (reason) => {
              const { error } = await supabase.rpc("support_set_phone_check", { _on: !board.data.phone_check, _reason: reason });
              if (error) throw error;
              return "Saved.";
            }} />
          </div>
        </>
      )}
    </Panel>
  );
}

export default Support;
