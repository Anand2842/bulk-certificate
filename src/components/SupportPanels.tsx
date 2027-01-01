import { useQuery } from "@tanstack/react-query";
import { OfferCard } from "@/components/ScanOffer";
import { ChangeForm, List, Loading, Panel, Problem, selectStyle } from "@/components/support-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import type { Feature } from "@/lib/features";
import { creditPacks } from "@/lib/pricing";
import { offerReasons, type PublicOffer } from "@/lib/scan-offer";
import { longDate } from "@/lib/usage";

const longTime = (value: string) => new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

type QueuedOffer = PublicOffer & { id: string; organization_id: string; org_name: string; status: string; headline_b: string | null; line_b: string | null; removed_reason: string | null; appeal: string | null; removed_before: number; updated_at: string; action_b: string | null; phone_b: string | null; url_b: string | null;
  history: { status: string; headline: string; reason: string | null; who: string | null; at: string }[];
  reports: { reason: keyof typeof offerReasons; detail: string | null }[] };

/** Offers that wait for a first check, were reported by a visitor, or whose issuer asked for another look. For one organisation: all of its offers, so any can be taken down. */
export function OfferQueue({ organizationId, onOpen }: { organizationId?: string; onOpen?: (id: string) => void }) {
  const queue = useQuery({
    queryKey: ["support-offers", organizationId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("support_offer_queue", { _organization_id: organizationId });
      if (error) throw error;
      return data as unknown as QueuedOffer[];
    },
  });
  return (
    <Panel title={organizationId ? "Offers" : "Offers to check"}>
      {queue.isPending ? <Loading /> : queue.isError ? <Problem error={queue.error} /> : !queue.data.length ? <p className="text-sm text-muted-foreground">{organizationId ? "No offers." : "Nothing is waiting."}</p> : (
        <ul className="divide-y text-sm">{queue.data.map((offer) => (
          <li key={offer.id} className="grid gap-4 py-4 sm:grid-cols-[18rem_minmax(0,1fr)]">
            <OfferCard offer={offer} issuer={offer.org_name} />
            <div className="min-w-0 space-y-2">
              <p><span className="break-words font-semibold">{offer.org_name}</span> · {offer.status === "review" ? `waiting since ${longTime(offer.updated_at)}` : offer.status} · {offer.removed_before} removed before</p>
              {(offer.url || offer.phone) && <p className="break-all text-muted-foreground">{offer.url ?? offer.phone}</p>}
              {(offer.headline_b || offer.line_b || offer.action_b) && <p className="break-words">Second version: {[offer.headline_b, offer.line_b, offer.action_b, offer.phone_b, offer.url_b].filter(Boolean).join(" · ")}</p>}
              {offer.reports.map((report, index) => <p key={index} className="break-words">Reported: {offerReasons[report.reason]}{report.detail && `. ${report.detail}`}</p>)}
              {offer.removed_reason && <p className="break-words">Removed: {offer.removed_reason}</p>}
              {offer.appeal && <p className="break-words">The issuer says: {offer.appeal}</p>}
              <ChangeForm label="Decide" onSubmit={async (reason, _requestId, form) => {
                const { error } = await supabase.rpc("support_decide_offer", { _id: offer.id, _allow: form.get("decision") === "allow", _reason: reason, _seen: offer.updated_at });
                if (error) throw error;
                return "Saved.";
              }}>
                <select name="decision" aria-label="Decision" className={selectStyle}><option value="allow">Allow</option><option value="remove">Remove</option></select>
              </ChangeForm>
              <p className="text-xs text-muted-foreground">The issuer reads the reason for a removal. Three removals end offers for that workspace.</p>
              <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">History</summary>
                <ol>{offer.history.map((change, index) => <li key={index} className="break-words">{longTime(change.at)} · {change.status} · {change.headline}{change.reason && ` · ${change.reason}`} · {change.who ?? "not signed in"}</li>)}</ol>
              </details>
              {onOpen && <Button size="sm" variant="outline" onClick={() => onOpen(offer.organization_id)}>Open organisation</Button>}
            </div>
          </li>
        ))}</ul>
      )}
    </Panel>
  );
}

const switches: Record<Feature, string> = {
  identity_check: "Refuse a correction to a different person’s name", scan_offers: "Offers and enquiries", scan_offer_prices: "Offer limits and prices (needs approved prices)", scan_offer_trial: "30-day offer trial",
  email_automations: "Automatic emails and reports", email_senders: "Sending from the issuer’s own address", end_date_reminders: "End date reminders and renewal requests", export_links: "Download links",
  extra_pages: "Extra pages behind the certificate", connections: "Webhooks, API and CRM", comparisons: "Comparisons and other issuers’ averages", alerts: "Alerts about scans and delivery",
  whatsapp: "WhatsApp delivery, ₹0.30 a message (needs Meta’s approval)",
  feedback: "Asking issuers for feedback and permission to quote them",
};

/** What Qertiva has switched on for everyone. */
export function SwitchesPanel() {
  const features = useQuery({
    queryKey: ["support-features"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_features");
      if (error) throw error;
      return data as Record<Feature, boolean>;
    },
  });
  return (
    <Panel title="Features">
      <p className="text-sm text-muted-foreground">A change applies to every customer. People with a page already open see it within five minutes.</p>
      {features.isPending ? <Loading /> : features.isError ? <Problem error={features.error} /> : (
        <>
          <ul className="grid gap-x-6 text-sm sm:grid-cols-2">{(Object.keys(switches) as Feature[]).map((name) => <li key={name} className="flex justify-between gap-3 border-b py-1.5"><span>{switches[name]}</span><strong>{features.data[name] ? "On" : "Off"}</strong></li>)}</ul>
          <ChangeForm label="Save" onSubmit={async (reason, _requestId, form) => {
            const { error } = await supabase.rpc("support_set_feature", { _name: String(form.get("name")), _on: form.get("on") === "on", _reason: reason });
            if (error) throw error;
            return "Saved.";
          }}>
            <select name="name" aria-label="Feature" className={`${selectStyle} max-w-72`}>{Object.entries(switches).map(([name, label]) => <option key={name} value={name}>{label}</option>)}</select>
            <select name="on" aria-label="On or off" className={selectStyle}><option value="on">Turn on</option><option value="off">Turn off</option></select>
          </ChangeForm>
        </>
      )}
    </Panel>
  );
}

type Outreach = { paused_at: string | null; reason: string | null; daily_limit: number; today: number; stops: number };
const stopReasons = { unsubscribed: "Asked to stop", complained: "Reported spam", bounced: "Bounced" };

/** Emails to people who are not customers. Certificate emails do not depend on any of this. */
export function OutreachPanel() {
  const outreach = useQuery({
    queryKey: ["support-outreach"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("support_outreach");
      if (error) throw error;
      return data as unknown as Outreach;
    },
  });
  return (
    <Panel title="Outreach emails">
      <p className="text-sm text-muted-foreground">For writing to people who are not customers yet. Pausing it does not stop any certificate email. One spam report pauses it until you start it again.</p>
      {outreach.isPending ? <Loading /> : outreach.isError ? <Problem error={outreach.error} /> : (
        <>
          <p className="text-sm"><strong>{outreach.data.paused_at ? "Paused" : "Running"}</strong>{outreach.data.reason && ` · ${outreach.data.reason}`} · {outreach.data.today} of {outreach.data.daily_limit} written to today · {outreach.data.stops.toLocaleString("en-IN")} on the stop list</p>
          <ChangeForm key={outreach.data.daily_limit} label="Save" onSubmit={async (reason, _requestId, form) => {
            const { error } = await supabase.rpc("support_set_outreach", { _running: form.get("running") === "on", _daily_limit: Number(form.get("limit")), _reason: reason });
            if (error) throw error;
            return "Saved.";
          }}>
            <select name="running" aria-label="Running or paused" className={selectStyle}><option value="off">Pause</option><option value="on">Run</option></select>
            <Input name="limit" type="number" required min={1} max={50} defaultValue={outreach.data.daily_limit} aria-label="Most people in a day" className="w-24" />
          </ChangeForm>
          <ChangeForm label="Add to the stop list" noReason onSubmit={async (_reason, _requestId, form) => {
            const { data, error } = await supabase.rpc("record_outreach_stop", { _email: String(form.get("email")), _reason: String(form.get("why")) });
            if (error) throw error;
            return data ? "Added. Outreach is paused." : "Added.";
          }}>
            <Input name="email" type="email" required aria-label="Email address" placeholder="Email address" className="w-56" />
            <select name="why" aria-label="What happened" className={selectStyle}>{Object.entries(stopReasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          </ChangeForm>
        </>
      )}
    </Panel>
  );
}

/** Codes that give a pack of credits without a payment. */
export function FreeCodesPanel() {
  const codes = useQuery({
    queryKey: ["support-free-codes"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("support_free_credit_codes");
      if (error) throw error;
      return data;
    },
  });
  return (
    <Panel title="Free credit codes">
      <p className="text-sm text-muted-foreground">A customer types the code under Certificate credits. They get the credits and that pack’s plan, once for each account. To change a code or switch it off, save it again with the same size.</p>
      {codes.isPending ? <Loading /> : codes.isError ? <Problem error={codes.error} /> : (
        <List empty="No codes yet.">{codes.data.map((row) => (
          <li key={row.code} className="flex flex-wrap justify-between gap-2 py-2"><span><strong className="break-all">{row.code}</strong> · {row.quantity.toLocaleString("en-IN")} credits</span>
            <span>{row.used} of {row.max_uses} used · {new Date(row.ends_at) <= new Date() ? "ended" : row.enabled ? `until ${longDate(row.ends_at)}` : "off"}</span></li>
        ))}</List>
      )}
      <ChangeForm label="Save code" onSubmit={async (reason, _requestId, form) => {
        const { error } = await supabase.rpc("support_save_free_credit_code", {
          _code: String(form.get("code")), _quantity: Number(form.get("quantity")), _max_uses: Number(form.get("uses")),
          _ends_at: `${form.get("ends")}T23:59:59+05:30`, _enabled: form.get("on") === "on", _reason: reason,
        });
        if (error) throw error;
        return "Saved.";
      }}>
        <Input name="code" required minLength={3} maxLength={32} pattern="[A-Za-z0-9_\-]+" aria-label="Code" placeholder="Code" autoComplete="off" className="w-36 uppercase" />
        <select name="quantity" aria-label="Credits" className={selectStyle}>{creditPacks.map((pack) => <option key={pack.quantity} value={pack.quantity}>{pack.name}, {pack.quantity.toLocaleString("en-IN")} credits</option>)}</select>
        <Input name="uses" type="number" required min={1} max={1000} aria-label="How many accounts can use it" placeholder="Uses" className="w-24" />
        <Input name="ends" type="date" required aria-label="Last day" className="w-40" />
        <select name="on" aria-label="On or off" className={selectStyle}><option value="on">On</option><option value="off">Off</option></select>
      </ChangeForm>
    </Panel>
  );
}

/** What the stand-ins for email, WhatsApp and webhooks would have sent. Hidden where there is none. */
export function TestMessages() {
  const { data } = useQuery({
    queryKey: ["support-test-messages"],
    queryFn: async () => {
      const { data: messages, error } = await supabase.rpc("support_test_messages");
      if (error) throw error;
      return messages as unknown as { id: string; channel: string; recipient: string; payload: unknown; created_at: string }[];
    },
  });
  if (!data?.length) return null;
  return (
    <Panel title="Test messages">
      <p className="text-sm text-muted-foreground">Kept here instead of being sent.</p>
      <List empty="">{data.map((message) => (
        <li key={message.id} className="py-2"><details><summary className="cursor-pointer break-all">{message.channel} · {message.recipient} · {new Date(message.created_at).toLocaleString("en-IN")}</summary>
          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-muted p-2 text-xs">{JSON.stringify(message.payload, null, 2)}</pre></details></li>
      ))}</List>
    </Panel>
  );
}
