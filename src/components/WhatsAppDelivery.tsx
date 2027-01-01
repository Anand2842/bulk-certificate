import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Loader2, MessageCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import {
  loadBatchWhatsApp, sendCertificateWhatsApp, whatsAppNotSentReason, whatsAppProblems, whatsAppStatusLabel, type QueuedWhatsApp,
} from "@/lib/certificate-whatsapp";
import { formatRupees } from "@/lib/pricing";
import { count } from "@/lib/usage";
import { usePurchase } from "@/lib/use-purchase";
import { errorMessage } from "@/lib/utils";

type MessageRow = { id: string; certificate_id: string; phone: string; status: string; detail: string | null; certificate: { recipient_name: string } | null };

export function WhatsAppCertificate({ certificate, onSent }: { certificate: { id: string; recipient_phone?: string | null }; onSent: () => void }) {
  const id = useId();
  const [phone, setPhone] = useState(certificate.recipient_phone ?? "");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  return (
    <form className="space-y-2 rounded-xl border p-3" onSubmit={async (event) => {
      event.preventDefault();
      setBusy(true);
      try {
        const reason = whatsAppNotSentReason(await sendCertificateWhatsApp({ certificateId: certificate.id, phone, consent }));
        setMessage(reason ? { text: reason, error: true } : { text: `Sending to ${phone}.` });
        if (!reason) onSent();
      } catch (failure) {
        setMessage({ text: errorMessage(failure, "Could not send the message."), error: true });
      } finally {
        setBusy(false);
      }
    }}>
      <Label htmlFor={id}>Send on WhatsApp</Label>
      <div className="flex gap-2">
        <Input id={id} type="tel" required value={phone} onChange={(event) => setPhone(event.target.value)} className="min-w-0" />
        <Button type="submit" variant="outline" disabled={busy}>{busy ? "Sending…" : "Send"}</Button>
      </div>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" required className="mt-1" checked={consent} onChange={(event) => setConsent(event.target.checked)} /> This person agreed to get messages from the issuer. A message costs ₹0.30.</label>
      {message && <p role={message.error ? "alert" : "status"} className={`text-sm ${message.error ? "text-destructive" : "text-muted-foreground"}`}>{message.text}</p>}
    </form>
  );
}

/** Messages are paid for in advance. 100 is the fewest. */
function BuyMessages({ organizationId, needed, price, onPaid }: { organizationId: string; needed: number; price: number; onPaid: () => void }) {
  const id = useId();
  const [messages, setMessages] = useState(Math.max(100, needed));
  const { busy, message, buy } = usePurchase("whatsapp", onPaid);
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
      event.preventDefault();
      void buy<{ messages: number | null }>({ organizationId, messages }, count(messages, "WhatsApp message"), (paid) => paid.messages && `${count(paid.messages, "message")} added.`);
    }}>
      <div className="space-y-1.5"><Label htmlFor={id}>Messages to buy</Label>
        <Input id={id} type="number" required min={100} max={100000} step={1} className="w-36" value={messages || ""} onChange={(event) => setMessages(Number(event.target.value))} /></div>
      <Button type="submit" disabled={busy}>{busy ? "Working…" : `Pay ${formatRupees(messages * price)}`}</Button>
      {message && <p role={message.error ? "alert" : "status"} className={`w-full text-sm ${message.error ? "text-destructive" : ""}`}>{message.text}</p>}
    </form>
  );
}

export function BatchWhatsApp({ batchId, canSend }: { batchId: string; canSend: boolean }) {
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<QueuedWhatsApp | null>(null);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [fixing, setFixing] = useState("");
  const status = useQuery({
    queryKey: ["batch-whatsapp", batchId],
    queryFn: () => loadBatchWhatsApp(batchId),
    refetchInterval: (query) => query.state.data?.statuses.queued || query.state.data?.statuses.sending ? 3000 : 15_000,
  });
  const statuses = status.data?.statuses ?? {};
  const total = Object.values(statuses).reduce((sum, value) => sum + value, 0);
  const problems = whatsAppProblems.reduce((sum, key) => sum + (statuses[key] ?? 0), 0);
  const waiting = (statuses.queued ?? 0) + (statuses.sending ?? 0);
  const toSend = status.data?.to_send ?? 0;
  const blocked = (status.data?.with_number ?? 0) - total + (statuses.failed ?? 0) - toSend;
  const left = status.data?.left ?? 0;
  const rows = useQuery({
    queryKey: ["batch-whatsapp-rows", batchId, onlyProblems, JSON.stringify(statuses)],
    enabled: total > 0,
    queryFn: async () => {
      let query = supabase.from("certificate_whatsapp").select("id, certificate_id, phone, status, detail, certificate:certificates(recipient_name)").eq("batch_id", batchId);
      if (onlyProblems) query = query.in("status", whatsAppProblems);
      const { data, error: failure } = await query.order("created_at", { ascending: false }).order("id").limit(100);
      if (failure) throw failure;
      return data as unknown as MessageRow[];
    },
    placeholderData: (previous) => previous,
  });

  async function send(request: Parameters<typeof sendCertificateWhatsApp>[0]) {
    setBusy(true);
    setError("");
    try {
      setResult(await sendCertificateWhatsApp(request));
      await status.refetch();
    } catch (failure) {
      setError(errorMessage(failure, "Could not send the messages. Try again."));
    } finally {
      setBusy(false);
    }
  }

  if (status.isPending) return <p role="status" className="text-sm text-muted-foreground">Loading WhatsApp delivery…</p>;
  if (status.isError) return <p role="alert" className="text-sm text-destructive">Could not load WhatsApp delivery.</p>;

  const skipped = result && [
    result.missing && `${result.missing} without a number`,
    result.invalid && `${result.invalid} with a number or name we cannot use`,
    result.stopped && `${result.stopped} who asked not to be messaged`,
    result.inactive && `${result.inactive} no longer valid`,
  ].filter(Boolean).join(", ");

  return (
    <section aria-labelledby="batch-whatsapp-heading" className="space-y-4 border-t pt-4 text-left">
      <h3 id="batch-whatsapp-heading" className="font-bold">Send on WhatsApp</h3>
      {total > 0 && (
        <dl aria-live="polite" className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {Object.entries(whatsAppStatusLabel).filter(([key]) => statuses[key]).map(([key, label]) => (
            <div key={key}><dt className="text-muted-foreground">{label}</dt><dd className="text-lg font-extrabold tabular-nums">{statuses[key].toLocaleString("en-IN")}</dd></div>
          ))}
        </dl>
      )}
      {!status.data.with_number && !total && <p className="text-sm text-muted-foreground">None of these recipients has a mobile number. Map a mobile number column when you issue the next batch.</p>}
      {canSend && !status.data.paid_plan && <p className="text-sm text-muted-foreground">WhatsApp comes with a paid pack, for {formatRupees(status.data.price_paise)} a message. <Link to="/billing" className="font-semibold text-foreground underline">See packs</Link></p>}
      {canSend && status.data.paid_plan && toSend > 0 && (
        <p className="text-sm">{count(toSend, "message")} × {formatRupees(status.data.price_paise)} = <strong>{formatRupees(toSend * status.data.price_paise)}</strong>. You have {count(left, "message")} left. A message that is not sent is not charged.</p>
      )}
      {canSend && status.data.paid_plan && toSend > left && <BuyMessages organizationId={status.data.organization_id} needed={toSend - left} price={status.data.price_paise} onPaid={() => void status.refetch()} />}
      {canSend && status.data.paid_plan && toSend > 0 && toSend <= left && (
        <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void send({ batchId, consent }); }}>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" required className="mt-1" checked={consent} onChange={(event) => setConsent(event.target.checked)} /> These recipients agreed to get messages from us. We keep a record that you confirmed this.</label>
          <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <MessageCircle />} Message {count(toSend, "recipient")}</Button>
        </form>
      )}
      {blocked > 0 && <p className="text-sm text-muted-foreground">{count(blocked, "recipient")} will not be messaged. The number or name cannot be used, or the person asked for no more messages.</p>}
      {canSend && waiting > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <span>{count(waiting, "message")} still to send. You can close this page.</span>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void send({ action: "continue" })}><RefreshCw /> Send now</Button>
        </div>
      )}
      {statuses.unconfirmed > 0 && <p className="text-sm text-muted-foreground">“Not confirmed” means WhatsApp did not answer. The message may have arrived, so ask before you send it again.</p>}
      {skipped && <p role="status" className="text-sm text-muted-foreground">Not messaged: {skipped}.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {total > 0 && (
        <div className="space-y-2">
          {problems > 0 && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyProblems} onChange={(event) => setOnlyProblems(event.target.checked)} /> Show only the {problems.toLocaleString("en-IN")} not sent or not confirmed</label>
          )}
          <ul aria-label="WhatsApp delivery by recipient" className="max-h-72 divide-y overflow-auto rounded-xl border text-sm">
            {rows.data?.map((row) => (
              <li key={row.id} className="space-y-2 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words font-semibold">{row.certificate?.recipient_name}</p>
                    <p className="break-words text-xs text-muted-foreground">{row.phone}{row.detail && ` · ${row.detail}`}</p>
                  </div>
                  <span className="flex items-center gap-2">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${row.status === "failed" ? "bg-destructive-soft text-destructive" : "bg-muted"}`}>{whatsAppStatusLabel[row.status]}</span>
                    {canSend && whatsAppProblems.includes(row.status) && <Button size="sm" variant="outline" onClick={() => setFixing(fixing === row.id ? "" : row.id)}>{fixing === row.id ? "Cancel" : "Fix"}</Button>}
                  </span>
                </div>
                {fixing === row.id && <WhatsAppCertificate certificate={{ id: row.certificate_id, recipient_phone: row.phone }} onSent={() => { setFixing(""); void status.refetch(); }} />}
              </li>
            ))}
          </ul>
          {rows.data?.length === 100 && <p className="text-xs text-muted-foreground">Showing the latest 100.</p>}
        </div>
      )}
    </section>
  );
}
