import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import QRCode from "qrcode";
import { leadStatuses } from "@/components/Enquiries";
import { OfferCard } from "@/components/ScanOffer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { callFunction } from "@/lib/edge-function";
import { endOfDay, indiaDay } from "@/lib/features";
import { formatRupees } from "@/lib/pricing";
import { openRazorpayCheckout, type CheckoutResult } from "@/lib/razorpay-checkout";
import type { PublicOffer } from "@/lib/scan-offer";
import { count, longDate } from "@/lib/usage";
import { errorMessage } from "@/lib/utils";
import { certificateShareLink, verifyOrigin } from "@/lib/verify-link";

type Offer = PublicOffer & {
  id: string; kind: string; headline_b: string | null; line_b: string | null; batch_id: string | null; course: string | null;
  issued_from: string | null; issued_to: string | null; shows_from: string; shows_until: string | null; status: "draft" | "review" | "live" | "paused" | "removed";
  removed_reason: string | null; appeal: string | null; spend_paise: number | null; shown: number; pressed: number; leads: number;
};
type Overview = {
  limit: number; plan: string; review: boolean; blocked: boolean; hide_introduction: boolean; trial: boolean; courses: string[]; offers: Offer[];
  period: { source: string; level: string; ends_at: string } | null; prices: { level: string; days: number; amount_paise: number }[] | null;
};
type Results = { compares: boolean; enough: boolean; winner: "a" | "b" | null; cost_per_lead_paise: number | null; statuses: Record<string, number>;
  sides: Record<"a" | "b", Record<"shown" | "pressed" | "leads" | "admitted", number>> };

const kinds = { course: "Next course", demo: "Free demo class", webinar: "Webinar", scholarship: "Scholarship", centre: "Visit a centre", renewal: "Renewal or refresher", link: "Something else" };
const actions = { form: "Leave name and mobile number", whatsapp: "Chat on WhatsApp", call: "Call", link: "Open a web page" };
const statusText = { draft: "Draft", review: "Being checked", live: "Live", paused: "Paused", removed: "Removed" };
const levels: Record<string, string> = { starter: "Starter", growth: "Growth", institute: "Institute" };
const selectStyle = "h-11 w-full rounded-lg border border-input bg-card px-3 text-sm";

/** Offers the issuer shows under a certificate's record. */
export default function ScanOffers({ organizationId, issuer }: { organizationId: string; issuer: string }) {
  const [editing, setEditing] = useState<Offer | "new" | null>(null);
  const [error, setError] = useState("");
  const overview = useQuery({
    queryKey: ["scan-offers", organizationId],
    queryFn: async () => {
      const { data, error: failure } = await supabase.rpc("list_scan_offers", { _organization_id: organizationId });
      if (failure) throw failure;
      if (!data) throw new Error("Only workspace admins can open this.");
      return data as unknown as Overview;
    },
  });
  if (overview.isPending) return <p role="status" className="workspace-panel p-6 text-sm text-muted-foreground">Loading offers…</p>;
  if (overview.isError) return <p role="alert" className="workspace-panel p-6 text-sm">{errorMessage(overview.error, "Could not load offers.")} <Button variant="outline" size="sm" onClick={() => void overview.refetch()}>Try again</Button></p>;
  const { offers, limit, blocked, trial, period, prices, plan, courses, review, hide_introduction } = overview.data;

  async function run(action: () => PromiseLike<{ error: unknown }>) {
    setError("");
    const { error: failure } = await action();
    if (failure) setError(errorMessage(failure, "Could not save. Try again."));
    void overview.refetch();
  }

  if (editing) return <OfferEditor organizationId={organizationId} issuer={issuer} offer={editing === "new" ? null : editing} courses={courses} canCompare={plan !== "free" && plan !== "starter"}
    onClose={() => { setEditing(null); void overview.refetch(); }} />;
  return (
    <section aria-label="Offers" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-prose text-sm text-muted-foreground">An offer appears under the result when someone checks one of your certificates. It never delays or covers the result.</p>
        {limit > 0 && <Button onClick={() => setEditing("new")}><Plus /> New offer</Button>}
      </div>
      {blocked && <p role="alert" className="workspace-panel p-4 text-sm">Offers are switched off for this workspace because three were removed. Contact support. Your certificates and their verification are not affected.</p>}
      {!blocked && limit === 0 && !prices && <p className="workspace-panel p-4 text-sm">Offers come with a paid plan. <Link to="/billing" className="font-semibold underline">See packs</Link></p>}
      {!blocked && limit === 0 && prices && offers.some(({ status }) => status === "live") && <p className="workspace-panel p-4 text-sm">Your offers are not showing. Choose a period below to show them again.</p>}
      {period && <p className="text-sm">{period.source === "trial" ? "Your free trial" : `Your ${levels[period.level]} offers`} runs until {longDate(period.ends_at)}.</p>}
      {trial && !blocked && <Button variant="outline" onClick={() => void run(() => supabase.rpc("start_offer_trial", { _organization_id: organizationId }))}>Try Growth offers free for 30 days</Button>}
      {prices && !blocked && <BuyOffers organizationId={organizationId} prices={prices} onPaid={() => void overview.refetch()} />}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {review && limit > 0 && <p className="text-sm text-muted-foreground">We check your first offers before they go live.</p>}
      {!offers.length && limit > 0 && <p className="workspace-panel p-6 text-sm text-muted-foreground">You have no offers yet.</p>}
      {offers.map((offer) => (
        <article key={offer.id} aria-label={offer.headline} className="workspace-panel space-y-3 p-4 text-sm sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="break-words text-base font-bold">{offer.headline}</h2>
              <p className="text-muted-foreground">{offer.status === "live" && limit === 0 ? "Not showing" : statusText[offer.status]}{offer.shows_until && ` · ${new Date(offer.shows_until) < new Date() ? "ended" : "until"} ${longDate(offer.shows_until)}`}</p>
            </div>
            {offer.status !== "removed" && (
              <div className="flex flex-wrap gap-1">
                <Button variant="outline" size="sm" onClick={() => setEditing(offer)}>Edit</Button>
                {offer.status === "live" || offer.status === "review"
                  ? <Button variant="outline" size="sm" onClick={() => void run(() => supabase.rpc("set_scan_offer_status", { _id: offer.id, _publish: false }))}>Pause</Button>
                  : <Button size="sm" onClick={() => void run(() => supabase.rpc("set_scan_offer_status", { _id: offer.id, _publish: true }))}>Publish</Button>}
              </div>
            )}
          </div>
          {offer.status === "removed" && <Appeal offer={offer} onSend={(message) => run(() => supabase.rpc("appeal_scan_offer", { _id: offer.id, _message: message }))} />}
          <dl className="flex flex-wrap gap-x-6 gap-y-2">
            {([["Shown", offer.shown], ["Pressed", offer.pressed], ["Enquiries", offer.leads]] as const).map(([label, value]) => (
              <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="text-lg font-extrabold tabular-nums">{value.toLocaleString("en-IN")}</dd></div>
            ))}
          </dl>
          {offer.status === "live" && limit > 0 && <TestScan organizationId={organizationId} offerId={offer.id} />}
          {plan !== "free" && plan !== "starter" && offer.shown > 0 && <OfferResults offer={offer} />}
        </article>
      ))}
      {plan !== "free" && plan !== "starter" ? (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={hide_introduction} onChange={(event) => { const hide = event.target.checked; void run(() => supabase.from("organizations").update({ hide_introduction: hide }).eq("id", organizationId)); }} />
          <span>When none of my offers fits, leave the space empty instead of showing “Issue certificates like this”.</span>
        </label>
      ) : <p className="text-xs text-muted-foreground">When none of your offers fits, the page shows a line about issuing certificates with Qertiva.</p>}
    </section>
  );
}

function Appeal({ offer, onSend }: { offer: Offer; onSend: (message: string) => Promise<void> }) {
  const [message, setMessage] = useState("");
  return (
    <div className="space-y-2">
      <p>Removed: {offer.removed_reason}</p>
      {offer.appeal ? <p className="text-muted-foreground">You asked us to look again. We will email you.</p> : (
        <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); void onSend(message); }}>
          <Input required maxLength={500} aria-label="Why should we look again?" placeholder="Why should we look again?" value={message} onChange={(event) => setMessage(event.target.value)} className="min-w-0 flex-1" />
          <Button type="submit" variant="outline">Ask for another look</Button>
        </form>
      )}
    </div>
  );
}

/** A QR code of a real certificate that shows this offer, to try on a phone. */
function TestScan({ organizationId, offerId }: { organizationId: string; offerId: string }) {
  const [state, setState] = useState<{ code?: string; link?: string; message?: string }>({});
  async function find() {
    setState({ message: "Looking for a certificate…" });
    const { data } = await supabase.from("certificates").select("id, verification_token").eq("organization_id", organizationId).eq("status", "active").order("created_at", { ascending: false }).limit(20);
    for (const certificate of data ?? []) {
      const { data: shown } = await supabase.rpc("get_scan_offer", { _certificate_id: certificate.id });
      if ((shown as { id?: string } | null)?.id !== offerId) continue;
      const link = certificateShareLink(verifyOrigin(), certificate.verification_token);
      return setState({ link, code: await QRCode.toDataURL(link, { width: 200, margin: 2 }) });
    }
    setState({ message: "None of your latest 20 certificates shows this offer. Check which certificates it is for." });
  }
  if (state.code) return <figure className="space-y-1"><img src={state.code} alt="QR code of one of your certificates" width={160} height={160} /><figcaption className="text-xs text-muted-foreground">Scan this with your phone, or <a href={state.link} target="_blank" rel="noopener noreferrer" className="underline">open the page</a>. Your visit is counted.</figcaption></figure>;
  return <div className="flex flex-wrap items-center gap-2"><Button variant="ghost" size="sm" onClick={() => void find()}>Test it with your phone</Button>{state.message && <span role="status" className="text-muted-foreground">{state.message}</span>}</div>;
}

function OfferResults({ offer }: { offer: Offer }) {
  const [open, setOpen] = useState(false);
  const results = useQuery({
    queryKey: ["offer-results", offer.id], enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_offer_results", { _offer_id: offer.id });
      if (error) throw error;
      return data as unknown as Results;
    },
  });
  const data = results.data;
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">Results</summary>
      {results.isError ? <p role="alert" className="mt-2 text-destructive">{errorMessage(results.error, "Could not load the results.")}</p> : !data ? <p role="status" className="mt-2 text-muted-foreground">Loading…</p> : (
        <div className="mt-2 space-y-3">
          <p>{Object.entries(leadStatuses).map(([key, label]) => `${label}: ${(data.statuses[key] ?? 0).toLocaleString("en-IN")}`).join(" · ")}</p>
          {data.cost_per_lead_paise !== null && <p>Each enquiry has cost {formatRupees(data.cost_per_lead_paise)}, from the amount you entered.</p>}
          {data.compares && (
            <>
              <div className="overflow-x-auto"><table className="w-full min-w-80 text-left">
                <thead className="text-xs text-muted-foreground"><tr><th scope="col" className="py-1">Wording</th>{["Shown", "Pressed", "Enquiries", "Admitted"].map((name) => <th key={name} scope="col" className="py-1 text-right">{name}</th>)}</tr></thead>
                <tbody>{(["a", "b"] as const).map((side) => (
                  <tr key={side} className="border-t"><th scope="row" className="break-words py-1 font-medium">{side === "a" ? offer.headline : offer.headline_b ?? offer.headline}</th>
                    {(["shown", "pressed", "leads", "admitted"] as const).map((key) => <td key={key} className="py-1 text-right tabular-nums">{data.sides[side][key].toLocaleString("en-IN")}</td>)}</tr>
                ))}</tbody>
              </table></div>
              <p>{data.winner ? `“${data.winner === "a" ? offer.headline : offer.headline_b ?? offer.headline}” is doing better. Edit the offer to use only that wording.`
                : data.enough ? "There is no clear difference yet. Keep both running, or keep the one you prefer." : "It is too early to choose. Each wording needs to be shown on 100 certificates, with 20 answers between them."}</p>
            </>
          )}
        </div>
      )}
    </details>
  );
}

const blank = { kind: "course", headline: "", line: "", headline_b: "", line_b: "", image_url: "", fee: "", starts_on: "", city: "", action: "form", phone: "", url: "", batch_id: "", course: "", issued_from: "", issued_to: "", shows_from: "", shows_until: "", spend: "" };
type Draft = typeof blank;

function OfferEditor({ organizationId, issuer, offer, courses, canCompare, onClose }: {
  organizationId: string; issuer: string; offer: Offer | null; courses: string[]; canCompare: boolean; onClose: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => {
    if (!offer) return blank;
    const day = (value: string | null) => value ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(value)) : "";
    const saved = Object.fromEntries(Object.keys(blank).map((key) => [key, String(offer[key as keyof Offer] ?? "")])) as Draft;
    return { ...saved, shows_from: new Date(offer.shows_from) > new Date() ? day(offer.shows_from) : "", shows_until: day(offer.shows_until), spend: offer.spend_paise === null ? "" : String(offer.spend_paise / 100) };
  });
  const [who, setWho] = useState(offer?.batch_id ? "batch" : offer?.course ? "course" : "all");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const batches = useQuery({
    queryKey: ["batch-names", organizationId],
    queryFn: async () => (await supabase.from("certificate_batches").select("id, name").eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(200)).data ?? [],
  });
  const set = (key: keyof Draft) => (event: { target: { value: string } }) => setDraft((current) => ({ ...current, [key]: event.target.value }));
  const field = (key: keyof Draft, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-1.5"><Label htmlFor={`offer-${key}`}>{label}</Label><Input id={`offer-${key}`} value={draft[key]} onChange={set(key)} {...props} /></div>
  );

  async function upload(file: File | undefined) {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) return setError("Choose a PNG, JPG or WebP picture under 2 MB.");
    setError("");
    setSaving(true);
    const bucket = supabase.storage.from("certificate-templates");
    const path = `${organizationId}/offers/${crypto.randomUUID()}.${file.type.split("/")[1]}`;
    const { error: failure } = await bucket.upload(path, file);
    setSaving(false);
    if (failure) return setError(errorMessage(failure, "Could not upload the picture."));
    setDraft((current) => ({ ...current, image_url: bucket.getPublicUrl(path).data.publicUrl }));
  }

  async function save(event: FormEvent, publish: boolean) {
    event.preventDefault();
    setSaving(true);
    setError("");
    const { spend, shows_from, shows_until, batch_id, course, ...rest } = draft;
    const { data: id, error: failure } = await supabase.rpc("save_scan_offer", { _organization_id: organizationId, _id: offer?.id, _offer: {
      ...rest, batch_id: who === "batch" ? batch_id : "", course: who === "course" ? course : "", spend_paise: spend ? Math.round(Number(spend) * 100) : null,
      // An offer that has started keeps its first day.
      ...(shows_from ? { shows_from: new Date(`${shows_from}T00:00:00+05:30`).toISOString() } : {}), shows_until: shows_until ? endOfDay(shows_until) : "",
    } as Json });
    const { error: publishFailure } = !failure && publish ? await supabase.rpc("set_scan_offer_status", { _id: id, _publish: true }) : { error: null };
    setSaving(false);
    if (failure || publishFailure) setError(errorMessage(failure ?? publishFailure, "Could not save. Try again."));
    else onClose();
  }

  const preview = { ...Object.fromEntries((["line", "image_url", "fee", "starts_on", "city", "phone", "url"] as const).map((key) => [key, draft[key] || null])), action: draft.action, headline: draft.headline || "Your headline" } as PublicOffer;
  return (
    <section aria-label={offer ? "Edit offer" : "New offer"} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <form className="workspace-panel space-y-4 p-4 sm:p-5" onSubmit={(event) => void save(event, true)}>
        <div className="space-y-1.5"><Label htmlFor="offer-kind">What is it?</Label><select id="offer-kind" className={selectStyle} value={draft.kind} onChange={set("kind")}>{Object.entries(kinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        {field("headline", "Headline", { required: true, maxLength: 60, placeholder: "Advanced Tally with GST" })}
        <div className="space-y-1.5"><Label htmlFor="offer-line">One line about it (optional)</Label><Textarea id="offer-line" rows={2} maxLength={120} value={draft.line} onChange={set("line")} /></div>
        <div className="grid gap-4 sm:grid-cols-3">{field("fee", "Fee (optional)", { maxLength: 40, placeholder: "₹4,500" })}{field("starts_on", "Starts on (optional)", { type: "date" })}{field("city", "City (optional)", { maxLength: 60 })}</div>
        <div className="space-y-1.5"><Label htmlFor="offer-picture">Picture (optional)</Label>
          <Input id="offer-picture" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void upload(event.target.files?.[0])} />
          {draft.image_url && <Button type="button" variant="ghost" size="sm" onClick={() => setDraft((current) => ({ ...current, image_url: "" }))}>Remove picture</Button>}</div>
        <div className="space-y-1.5"><Label htmlFor="offer-action">What can people do?</Label><select id="offer-action" className={selectStyle} value={draft.action} onChange={set("action")}>{Object.entries(actions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        {(draft.action === "whatsapp" || draft.action === "call") && field("phone", "Mobile number", { type: "tel", required: true })}
        {draft.action === "link" && field("url", "Web address", { type: "url", required: true, placeholder: "https://" })}
        {draft.action === "form" && <p className="text-xs text-muted-foreground">People tick a box agreeing that {issuer} may contact them. It starts empty.</p>}
        <fieldset className="space-y-3 border-t pt-4"><legend className="text-sm font-bold">Who sees it</legend>
          <select aria-label="Which certificates" className={selectStyle} value={who} onChange={(event) => setWho(event.target.value)}><option value="all">Every certificate</option><option value="batch">One batch</option>{courses.length > 0 && <option value="course">One course</option>}</select>
          {who === "batch" && <select aria-label="Batch" required className={selectStyle} value={draft.batch_id} onChange={set("batch_id")}><option value="">Choose a batch</option>{batches.data?.map((batch) => <option key={batch.id} value={batch.id}>{batch.name}</option>)}</select>}
          {who === "course" && <select aria-label="Course" required className={selectStyle} value={draft.course} onChange={set("course")}><option value="">Choose a course</option>{courses.map((course) => <option key={course}>{course}</option>)}</select>}
          <div className="grid gap-4 sm:grid-cols-2">{field("issued_from", "Issued from (optional)", { type: "date" })}{field("issued_to", "Issued until (optional)", { type: "date" })}{field("shows_from", "Show from (optional)", { type: "date" })}{field("shows_until", "Show until (optional)", { type: "date", min: indiaDay() })}</div>
        </fieldset>
        {canCompare && (
          <details className="border-t pt-4" open={Boolean(draft.headline_b || draft.line_b || draft.spend)}><summary className="cursor-pointer text-sm font-bold">Compare two wordings, and count the cost</summary>
            <div className="mt-3 space-y-4">{field("headline_b", "Second headline", { maxLength: 60 })}{field("line_b", "Second line", { maxLength: 120 })}
              <p className="text-xs text-muted-foreground">Half of your certificates show the second wording. The same certificate always shows the same one.</p>
              {field("spend", "What you spent on this offer, in rupees", { type: "number", min: 0, step: "0.01" })}</div>
          </details>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={saving}>{saving ? "Saving…" : offer?.status === "live" ? "Save" : "Save and publish"}</Button>
          {offer?.status !== "live" && <Button type="button" variant="outline" disabled={saving || !draft.headline.trim()} onClick={(event) => void save(event, false)}>Save as draft</Button>}
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        </div>
      </form>
      <aside aria-label="Preview" className="space-y-2">
        <h2 className="text-sm font-bold">On a phone</h2>
        <div className="mx-auto max-w-[22.5rem] rounded-[28px] border-8 border-foreground bg-background p-3">
          <p className="mb-3 rounded-xl border bg-card p-3 text-center text-sm font-bold text-success">Record found — compare details</p>
          <OfferCard offer={preview} issuer={issuer} />
        </div>
      </aside>
    </section>
  );
}

function BuyOffers({ organizationId, prices, onPaid }: { organizationId: string; prices: NonNullable<Overview["prices"]>; onPaid: () => void }) {
  const [chosen, setChosen] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  const call = <T,>(body: Record<string, unknown>) => callFunction<T>("offer-checkout", body, "Payment is not available. Contact support.");

  async function confirm(payment: CheckoutResult) {
    const { endsAt } = await call<{ endsAt: string | null }>({ action: "confirm", orderId: payment.razorpay_order_id, paymentId: payment.razorpay_payment_id, signature: payment.razorpay_signature });
    setMessage({ text: endsAt ? `Your offers run until ${longDate(endsAt)}.` : "We are waiting for the bank to confirm. This page will update by itself." });
    onPaid();
  }
  const failed = (failure: unknown) => { setBusy(false); setMessage({ text: errorMessage(failure, "The payment could not be completed."), error: true }); };

  async function buy() {
    const { level, days } = prices[chosen];
    setBusy(true);
    setMessage(undefined);
    try {
      const order = await call<{ orderId: string; amount: number; keyId: string; mock?: boolean }>({ action: "start", organizationId, level, days });
      // The stand-in for Razorpay on test systems has no payment window.
      if (order.mock) { await confirm(await call<CheckoutResult>({ action: "mock-pay", orderId: order.orderId })); return setBusy(false); }
      await openRazorpayCheckout({
        key: order.keyId, order_id: order.orderId, amount: order.amount, currency: "INR", name: "Qertiva", description: `${levels[level]} offers for ${days} days`,
        modal: { ondismiss: () => setBusy(false) },
        handler: (payment) => { void confirm(payment).then(() => setBusy(false)).catch(failed); },
      });
    } catch (failure) { failed(failure); }
  }

  return (
    <div className="workspace-panel flex flex-wrap items-end gap-3 p-4">
      <div className="space-y-1.5"><Label htmlFor="offer-period">Show offers for</Label>
        <select id="offer-period" className={selectStyle} value={chosen} onChange={(event) => setChosen(Number(event.target.value))}>
          {prices.map(({ level, days, amount_paise }, index) => <option key={index} value={index}>{levels[level]}, {count(days, "day")}: {formatRupees(amount_paise)}</option>)}
        </select></div>
      <Button disabled={busy} onClick={() => void buy()}>{busy ? "Working…" : "Pay"}</Button>
      {message && <p role={message.error ? "alert" : "status"} className={`w-full text-sm ${message.error ? "text-destructive" : ""}`}>{message.text}</p>}
    </div>
  );
}
