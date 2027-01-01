import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Mail, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GrowthNote } from "@/components/GrowthNote";
import { BatchWhatsApp } from "@/components/WhatsAppDelivery";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import {
  certificateEmailEnabled, emailStatusLabel, loadBatchEmails, notSentReason, problemStatuses, sendCertificateEmails, type QueuedEmails,
} from "@/lib/certificate-email";
import { indiaDay, useFeatures } from "@/lib/features";
import { count } from "@/lib/usage";
import { errorMessage } from "@/lib/utils";

/** Free and Starter get only the first three. */
type Engagement = { issued: number; scans: number; shares: number; certificates_scanned?: number; views?: number; downloads?: number };
type EmailRow = { id: string; certificate_id: string; email: string; status: string; detail: string | null; certificate: { recipient_name: string } | null };

export function EngagementNumbers({ kind, id }: { kind: "batch" | "print_order"; id: string }) {
  const engagement = useQuery({
    queryKey: ["engagement", kind, id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_engagement", { _kind: kind, _id: id });
      if (error) throw error;
      return data as unknown as Engagement | null;
    },
  });
  if (engagement.isPending) return <p role="status" className="text-sm text-muted-foreground">Loading activity…</p>;
  if (!engagement.data) return <p role="alert" className="text-sm text-destructive">Could not load the activity.</p>;
  const { issued, scans, certificates_scanned, views, downloads, shares } = engagement.data;
  const numbers: [string, string][] = [
    ["Certificates issued", issued.toLocaleString("en-IN")],
    ["Scans", scans.toLocaleString("en-IN")],
    // Recipients of printed certificates have no online copy to open or share.
    ...(kind === "batch" ? [["Shares", shares.toLocaleString("en-IN")]] as [string, string][] : []),
  ];
  if (certificates_scanned !== undefined) numbers.push(
    ["Certificates scanned", `${certificates_scanned.toLocaleString("en-IN")} of ${issued.toLocaleString("en-IN")}`],
    ...(kind === "batch" ? [["Opened by recipients", (views ?? 0).toLocaleString("en-IN")], ["Downloads", (downloads ?? 0).toLocaleString("en-IN")]] as [string, string][] : []),
  );
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        {numbers.map(([label, value]) => (
          <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="text-lg font-extrabold tabular-nums">{value}</dd></div>
        ))}
      </dl>
      {certificates_scanned === undefined && <GrowthNote />}
    </>
  );
}

export function BatchActivityDialog({ batch, canSend, onClose }: {
  batch: { id: string; name: string };
  canSend: boolean;
  onClose: () => void;
}) {
  const { whatsapp } = useFeatures();
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle className="break-words">{batch.name}</DialogTitle>
          <DialogDescription>Scans{certificateEmailEnabled || whatsapp ? " and delivery" : ""} for this batch.</DialogDescription>
        </DialogHeader>
        <EngagementNumbers kind="batch" id={batch.id} />
        {certificateEmailEnabled && <BatchEmails batchId={batch.id} canSend={canSend} />}
        {whatsapp && <BatchWhatsApp batchId={batch.id} canSend={canSend} />}
      </DialogContent>
    </Dialog>
  );
}

export function BatchEmails({ batchId, canSend }: { batchId: string; canSend: boolean }) {
  const { user } = useAuth();
  const [replyTo, setReplyTo] = useState(user?.email ?? "");
  const [sendAt, setSendAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<QueuedEmails | null>(null);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const status = useQuery({
    queryKey: ["batch-emails", batchId],
    queryFn: () => loadBatchEmails(batchId),
    refetchInterval: (query) => query.state.data && (query.state.data.statuses.queued ?? 0) + (query.state.data.statuses.sending ?? 0) > query.state.data.report.scheduled ? 3000 : 15_000,
  });
  const statuses = status.data?.statuses ?? {};
  const total = Object.values(statuses).reduce((sum, value) => sum + value, 0);
  const problems = problemStatuses.reduce((sum, key) => sum + (statuses[key] ?? 0), 0);
  const report = status.data?.report;
  const waiting = (statuses.queued ?? 0) + (statuses.sending ?? 0) - (report?.scheduled ?? 0);
  const notWritten = report?.unwritten ?? 0;
  const rows = useQuery({
    queryKey: ["batch-email-rows", batchId, onlyProblems, JSON.stringify(statuses)],
    enabled: total > 0,
    queryFn: async () => {
      let query = supabase.from("certificate_emails").select("id, certificate_id, email, status, detail, certificate:certificates(recipient_name)").eq("batch_id", batchId);
      if (onlyProblems) query = query.in("status", problemStatuses);
      const { data, error: failure } = await query.order("created_at", { ascending: false }).order("id").limit(100);
      if (failure) throw failure;
      return data as unknown as EmailRow[];
    },
    placeholderData: (previous) => previous,
  });

  async function send(action: () => Promise<QueuedEmails | null>) {
    setBusy(true);
    setError("");
    try {
      setResult(await action());
      await status.refetch();
    } catch (failure) {
      setError(errorMessage(failure, "Could not send the emails. Try again."));
    } finally {
      setBusy(false);
    }
  }

  if (status.isPending) return <p role="status" className="text-sm text-muted-foreground">Loading email delivery…</p>;
  if (status.isError) return <p role="alert" className="text-sm text-destructive">Could not load email delivery.</p>;

  const skipped = result && [
    result.missing && `${result.missing} without an address`,
    result.invalid && `${result.invalid} with an address or name we cannot use`,
    result.inactive && `${result.inactive} no longer valid`,
  ].filter(Boolean).join(", ");

  const numbers: [string, number][] = [
    ["Sent", status.data.report.sent], ["Delivered", status.data.report.delivered], ["Bounced", status.data.report.bounced],
    ...(status.data.report.opened === undefined ? [] : [["Opened", status.data.report.opened], ["Clicked", status.data.report.clicked ?? 0]] as [string, number][]),
    // These are shown only when there are some.
    ...["queued", "sending", "delayed", "failed", "suppressed", "complained"].filter((key) => statuses[key]).map((key): [string, number] => [emailStatusLabel[key], statuses[key]]),
  ];

  return (
    <section aria-labelledby="batch-email-heading" className="space-y-4 border-t pt-4 text-left">
      <h3 id="batch-email-heading" className="font-bold">Email certificates</h3>
      {total > 0 && (
        <dl aria-live="polite" className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {numbers.map(([label, value]) => (
            <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="text-lg font-extrabold tabular-nums">{value.toLocaleString("en-IN")}</dd></div>
          ))}
        </dl>
      )}
      {status.data.report.suspended && <p role="alert" className="text-sm text-destructive">Sending is paused for this workspace because too many emails bounced or were reported as spam. Contact support.</p>}
      {status.data.report.sent > 0 && (
        <p className="text-sm text-muted-foreground">Each person is counted once.{status.data.report.clicked !== undefined && " Clicked means they opened their certificate after the email."}{status.data.report.reminders > 0 && ` ${count(status.data.report.reminders, "reminder")} sent since.`}</p>
      )}
      {!status.data.with_address && !total && <p className="text-sm text-muted-foreground">None of these recipients has an email address. Map an email column when you issue the next batch.</p>}
      {canSend && notWritten > 0 && (
        <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void send(() => sendCertificateEmails({ batchId, replyTo, sendAt: sendAt ? new Date(`${sendAt}:00+05:30`).toISOString() : undefined })); }}>
          <div className="space-y-1.5">
            <Label htmlFor="email-reply-to">Replies go to</Label>
            <Input id="email-reply-to" type="email" value={replyTo} onChange={(event) => setReplyTo(event.target.value)} aria-describedby="email-reply-to-help" />
            <p id="email-reply-to-help" className="text-xs text-muted-foreground">Recipients can see this address. Each one gets a private link to download and share their certificate.</p>
          </div>
          {/* Like the count of opens, this comes with Growth. */}
          {status.data.report.opened !== undefined && <div className="space-y-1.5">
            <Label htmlFor="email-send-at">Send later (optional)</Label>
            <Input id="email-send-at" type="datetime-local" className="w-60" value={sendAt} min={`${indiaDay()}T00:00`} max={`${indiaDay(59)}T23:59`} onChange={(event) => setSendAt(event.target.value)} aria-describedby="email-send-at-help" />
            <p id="email-send-at-help" className="text-xs text-muted-foreground">India time, up to 60 days ahead. On the day of the ceremony, for example. Leave it empty to send now.</p>
          </div>}
          <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Mail />} {sendAt ? "Schedule for" : "Email"} {count(notWritten, "recipient")}</Button>
        </form>
      )}
      {status.data.report.scheduled > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <span>{count(status.data.report.scheduled, "email")} will be sent from {new Date(status.data.report.scheduled_for!).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })}.</span>
          {canSend && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void send(async () => {
            const { error: failure } = await supabase.rpc("cancel_scheduled_emails", { _batch_id: batchId });
            if (failure) throw failure;
            return null;
          })}>Do not send them</Button>}
        </div>
      )}
      {canSend && waiting > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <span>{count(waiting, "email")} still to send. You can close this page.</span>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void send(() => sendCertificateEmails({ action: "continue" }))}><RefreshCw /> Send now</Button>
        </div>
      )}
      {status.data.report.blocked > 0 && <p className="text-sm text-muted-foreground">{count(status.data.report.blocked, "recipient")} will not be emailed, because they asked for no more emails, reported spam or have an address that bounced.</p>}
      {skipped && <p role="status" className="text-sm text-muted-foreground">Not emailed: {skipped}.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {total > 0 && (
        <div className="space-y-2">
          {problems > 0 && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyProblems} onChange={(event) => setOnlyProblems(event.target.checked)} /> Show only the {problems.toLocaleString("en-IN")} with a problem</label>
          )}
          <ul aria-label="Email delivery by recipient" className="max-h-72 divide-y overflow-auto rounded-xl border text-sm">
            {rows.data?.map((row) => <EmailRowItem key={row.id} row={row} canSend={canSend} replyTo={replyTo} onSent={() => void status.refetch()} />)}
          </ul>
          {rows.data?.length === 100 && <p className="text-xs text-muted-foreground">Showing the latest 100.</p>}
        </div>
      )}
    </section>
  );
}

function EmailRowItem({ row, canSend, replyTo, onSent }: { row: EmailRow; canSend: boolean; replyTo: string; onSent: () => void }) {
  const [address, setAddress] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function resend() {
    setBusy(true);
    try {
      const reason = notSentReason(await sendCertificateEmails({ certificateId: row.certificate_id, email: address ?? row.email, replyTo }));
      setMessage(reason ?? "");
      if (!reason) { setAddress(null); onSent(); }
    } catch (failure) {
      setMessage(errorMessage(failure, "Could not send this email."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="space-y-2 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words font-semibold">{row.certificate?.recipient_name}</p>
          <p className="break-all text-xs text-muted-foreground">{row.email}{row.detail && ` · ${row.detail}`}</p>
        </div>
        <span className="flex items-center gap-2">
          <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${problemStatuses.includes(row.status) ? "bg-destructive-soft text-destructive" : "bg-muted"}`}>{emailStatusLabel[row.status]}</span>
          {canSend && problemStatuses.includes(row.status) && address === null && <Button size="sm" variant="outline" onClick={() => setAddress(row.email)}>Fix</Button>}
        </span>
      </div>
      {address !== null && (
        <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); void resend(); }}>
          <Input type="email" required aria-label={`Email address for ${row.certificate?.recipient_name}`} value={address} onChange={(event) => setAddress(event.target.value)} className="min-w-0 flex-1" />
          <Button type="submit" size="sm" disabled={busy}>Send</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => { setAddress(null); setMessage(""); }}>Cancel</Button>
        </form>
      )}
      {message && <p role="alert" className="text-xs text-destructive">{message}</p>}
    </li>
  );
}
