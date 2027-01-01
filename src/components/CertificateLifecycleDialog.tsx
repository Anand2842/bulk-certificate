import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ExtendForm } from "@/components/ExtendForm";
import { CorrectionFields } from "@/components/CorrectionFields";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import type { Json, Tables } from "@/integrations/supabase/types";
import { certificateGenerationConfig } from "@/lib/certificate-issuance";
import { sanitizeText } from "@/lib/certificate-layout";
import { certificateEmailEnabled, notSentReason, sendCertificateEmails } from "@/lib/certificate-email";
import { certificateWhatsAppEnabled } from "@/lib/certificate-whatsapp";
import { cleanDetails } from "@/lib/correctable-details";
import { WhatsAppCertificate } from "@/components/WhatsAppDelivery";
import { longDate } from "@/lib/usage";
import { errorMessage } from "@/lib/utils";

export type ManagedCertificate = Pick<Tables<"certificates">,
  "id" | "organization_id" | "template_id" | "recipient_name" | "serial_number" | "recipient_email" | "recipient_phone">;

type LifecycleAction = "correct" | "revoke" | "expire" | "reissue";
type LifecycleEvent = {
  id: string;
  action: "revoked" | "expired" | "reissue_requested" | "reissued" | "corrected" | "extended";
  reason: string;
  previous_status: string;
  actor_id: string | null;
  occurred_at: string;
  batch_status: string | null;
  replacement_serial: string | null;
  replacement_token: string | null;
  original_serial: string;
  previous_name: string | null;
  new_name: string | null;
  actor: string | null;
  corrected_details: { key: string; old: string | null; new: string }[] | null;
  previous_end: string | null;
  new_end: string | null;
};
type LifecycleDetails = { status: string; events: LifecycleEvent[] };

const actionLabel: Record<LifecycleAction, string> = { correct: "Correct details", revoke: "Revoke", expire: "Expire", reissue: "Reissue" };
const actionDescription: Record<LifecycleAction, string> = {
  correct: "The code, QR code and link stay the same, and no credit is used. Anyone who scans an old copy sees the corrected record.",
  revoke: "The public verification page will show this certificate as revoked straight away. Copies already downloaded or printed cannot be changed or taken back, but anyone who scans one will see it was revoked.",
  expire: "The public verification page will show this certificate as expired immediately.",
  reissue: "The replacement gets a new certificate ID and verification link. It uses one credit. This certificate will show as replaced straight away.",
};
const eventLabel: Record<LifecycleEvent["action"], string> = {
  revoked: "Revoked",
  expired: "Expired",
  reissue_requested: "Reissue requested",
  reissued: "Replacement issued",
  corrected: "Corrected",
  extended: "Validity extended",
};
const pendingReissue = (details?: LifecycleDetails) => details?.events.some(({ action, batch_status }) =>
  action === "reissue_requested" && (batch_status === "pending" || batch_status === "processing"));

async function loadLegacyConfig(certificate: ManagedCertificate): Promise<Json> {
  const [template, fields, issuer] = await Promise.all([
    supabase.from("templates").select("*").eq("id", certificate.template_id).single(),
    supabase.from("template_fields").select("*").eq("template_id", certificate.template_id).order("sort_order"),
    supabase.from("organizations").select("name, brand_primary_color").eq("id", certificate.organization_id).single(),
  ]);
  if (template.error || fields.error || issuer.error) {
    throw new Error("Could not load this certificate’s saved template. Try again.");
  }
  return certificateGenerationConfig(template.data, fields.data, issuer.data.name, issuer.data.brand_primary_color, new Date()) as unknown as Json;
}

export function EmailCertificate({ certificate, replyTo, onSent }: { certificate: { id: string; recipient_email?: string | null }; replyTo?: string; onSent: () => void }) {
  const [email, setEmail] = useState(certificate.recipient_email ?? "");
  const [cc, setCc] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  return (
    <form className="space-y-1.5 rounded-xl border p-3" onSubmit={async (event) => {
      event.preventDefault();
      setBusy(true);
      try {
        const reason = notSentReason(await sendCertificateEmails({ certificateId: certificate.id, email, replyTo, cc: cc.trim() || undefined }));
        setMessage(reason ? { text: reason, error: true } : { text: `Sending to ${email}.` });
        if (!reason) onSent();
      } catch (failure) {
        setMessage({ text: errorMessage(failure, "Could not send the email."), error: true });
      } finally {
        setBusy(false);
      }
    }}>
      <Label htmlFor="certificate-email">Email this certificate</Label>
      <div className="flex gap-2">
        <Input id="certificate-email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} className="min-w-0" />
        <Button type="submit" variant="outline" disabled={busy}>{busy ? "Sending…" : "Send"}</Button>
      </div>
      <Input type="email" aria-label="Send a copy to (optional)" placeholder="Send a copy to (optional)" value={cc} onChange={(event) => setCc(event.target.value)} />
      {message && <p role={message.error ? "alert" : "status"} className={`text-sm ${message.error ? "text-destructive" : "text-muted-foreground"}`}>{message.text}</p>}
    </form>
  );
}

export function CertificateLifecycleDialog({ certificate, onClose, onChanged }: {
  certificate: ManagedCertificate;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { user } = useAuth();
  const [action, setAction] = useState<LifecycleAction | null>(null);
  const [reason, setReason] = useState("");
  const [name, setName] = useState(certificate.recipient_name);
  const [corrections, setCorrections] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [extending, setExtending] = useState(false);
  const request = useRef<{ key: string; id: string }>();
  const previousStatus = useRef<string>();
  const details = useQuery({
    queryKey: ["certificate-lifecycle", certificate.id],
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("get_certificate_lifecycle", { _certificate_id: certificate.id }).abortSignal(signal);
      if (error) throw error;
      if (!data) throw new Error("Certificate unavailable.");
      return data as unknown as LifecycleDetails;
    },
    refetchInterval: (query) => pendingReissue(query.state.data) ? 2500 : false,
  });
  const status = details.data?.status;
  const currentName = details.data?.events.find(({ action: done }) => done === "corrected")?.new_name ?? certificate.recipient_name;

  useEffect(() => {
    if (!status) return;
    if (previousStatus.current && previousStatus.current !== status) onChanged();
    previousStatus.current = status;
  }, [status, onChanged]);

  function selectAction(next: LifecycleAction | null) {
    setAction(next);
    setReason("");
    setName(currentName);
    setCorrections({});
    setError("");
    setNotice("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const note = reason.trim();
    const recipientName = sanitizeText(name).trim();
    if (!action || !note || !recipientName || saving) return;
    const key = JSON.stringify([action, note, recipientName, corrections]);
    if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
    if (action === "correct") {
      setSaving(true);
      setError("");
      try {
        const { error: failure } = await supabase.rpc("correct_certificate", {
          _certificate_id: certificate.id, _recipient_name: recipientName, _details: cleanDetails(corrections), _reason: note, _request_id: request.current.id,
        });
        if (failure) throw failure;
        request.current = undefined;
        await details.refetch();
        selectAction(null);
        setNotice(await tellRecipient());
        onChanged();
      } catch (failure) {
        setError(errorMessage(failure, "Could not save the correction."));
      } finally {
        setSaving(false);
      }
      return;
    }
    const args = {
      _certificate_id: certificate.id, _action: action, _reason: note, _request_id: request.current.id,
      ...(action === "reissue" && { _recipient_name: recipientName }),
    };
    setSaving(true);
    setError("");
    try {
      const result = await supabase.rpc("manage_certificate_lifecycle", args);
      if (action === "reissue" && result.error?.code === "PT422") {
        const legacyConfig = await loadLegacyConfig(certificate);
        const queued = await supabase.rpc("manage_certificate_lifecycle", { ...args, _legacy_config: legacyConfig });
        if (queued.error) throw queued.error;
      } else if (result.error) {
        throw result.error;
      }
      request.current = undefined;
      selectAction(null);
      await details.refetch();
      onChanged();
    } catch (failure) {
      setError(errorMessage(failure, "Could not update the certificate."));
      void details.refetch();
    } finally {
      setSaving(false);
    }
  }

  /** The correction is already saved, so a failed email is reported here and not as a failed correction. */
  async function tellRecipient() {
    if (!certificateEmailEnabled || !certificate.recipient_email) return "Corrected. Send the recipient the new PDF.";
    try {
      const problem = notSentReason(await sendCertificateEmails({ certificateId: certificate.id, email: certificate.recipient_email, replyTo: user?.email }));
      return problem ? `Corrected, but the recipient was not emailed. ${problem}` : `Corrected. Sending it again to ${certificate.recipient_email}.`;
    } catch (failure) {
      return `Corrected, but the recipient was not emailed. ${errorMessage(failure, "Send it again below.")}`;
    }
  }

  const preparing = pendingReissue(details.data);
  const canReissue = status === "active" || status === "revoked" || status === "expired";

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Manage certificate</DialogTitle>
          <DialogDescription className="break-words">{currentName} · {certificate.serial_number}</DialogDescription>
        </DialogHeader>
        {details.isPending && <p role="status" className="text-sm text-muted-foreground">Loading lifecycle history…</p>}
        {details.isError && (
          <p role="alert" className="text-sm text-destructive">Could not load lifecycle history.{" "}
            <Button variant="outline" size="sm" onClick={() => void details.refetch()}>Try again</Button>
          </p>
        )}
        {status && (
          <p role="status" className="text-sm">
            <span className="rounded-full bg-muted px-2 py-1 font-semibold capitalize">{status}</span>
            {preparing && <span className="ml-2">Replacement is being prepared.</span>}
          </p>
        )}
        {notice && <p role="status" className="text-sm font-semibold">{notice}</p>}
        {status === "active" && !action && certificateEmailEnabled && <EmailCertificate certificate={certificate} replyTo={user?.email} onSent={onChanged} />}
        {status === "active" && !action && certificateWhatsAppEnabled && <WhatsAppCertificate certificate={certificate} onSent={onChanged} />}
        {status && !action && !extending && (
          <div className="flex flex-wrap gap-2">
            {status === "active" && (["correct", "revoke", "expire"] as const).map((next) => (
              <Button key={next} variant="outline" onClick={() => selectAction(next)}>{actionLabel[next]}</Button>
            ))}
            {status === "active" && <Button variant="outline" onClick={() => { setNotice(""); setExtending(true); }}>Extend validity</Button>}
            {canReissue && <Button variant="outline" disabled={preparing} onClick={() => selectAction("reissue")}>Reissue</Button>}
          </div>
        )}
        {extending && <ExtendForm organizationId={certificate.organization_id} certificateIds={[certificate.id]} onCancel={() => setExtending(false)}
          onDone={(changed) => { setExtending(false); setNotice(changed ? "Validity extended." : "Nothing changed. The new date must be later than the current one."); void details.refetch(); onChanged(); }} />}
        {action && (
          <form onSubmit={(event) => void submit(event)} className="space-y-3 rounded-xl border p-3">
            <p className="text-sm text-muted-foreground">{actionDescription[action]}</p>
            {action === "reissue" && (
              <div className="space-y-1.5">
                <Label htmlFor="certificate-lifecycle-name">Recipient name</Label>
                <Input id="certificate-lifecycle-name" value={name} onChange={(event) => setName(event.target.value)}
                  required disabled={saving} autoComplete="off" aria-describedby="certificate-lifecycle-name-help" />
                <p id="certificate-lifecycle-name-help" className="text-xs text-muted-foreground">Correct the spelling here if needed.</p>
              </div>
            )}
            {action === "correct" && <CorrectionFields certificateId={certificate.id} name={name} onName={setName} details={corrections} onDetails={setCorrections} disabled={saving} />}
            <div className="space-y-1.5">
              <Label htmlFor="certificate-lifecycle-reason">Reason</Label>
              <Textarea id="certificate-lifecycle-reason" value={reason} onChange={(event) => setReason(event.target.value)}
                maxLength={500} required disabled={saving} aria-describedby="certificate-lifecycle-reason-visibility" />
              <p id="certificate-lifecycle-reason-visibility" className="text-xs text-muted-foreground">Visible to workspace admins.</p>
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={saving} onClick={() => selectAction(null)}>Back</Button>
              <Button type="submit" variant={action === "reissue" || action === "correct" ? "default" : "destructive"} disabled={!reason.trim() || !name.trim() || saving}>
                {saving ? "Saving…" : action === "correct" ? "Save the correction" : `${actionLabel[action]} certificate`}
              </Button>
            </div>
          </form>
        )}
        {details.data && (
          <section aria-label="Lifecycle history" className="space-y-2">
            <h3 className="font-semibold">Lifecycle history</h3>
            {!details.data.events.length && <p className="text-sm text-muted-foreground">No lifecycle changes recorded.</p>}
            <ol className="divide-y">
              {details.data.events.map((item) => (
                <li key={item.id} className="space-y-1 py-3 text-sm">
                  <p className="font-semibold">
                    {eventLabel[item.action]}
                    {item.action === "reissue_requested" && item.batch_status && <span className="ml-2 font-normal capitalize">· {item.batch_status}</span>}
                  </p>
                  {item.action === "corrected" && item.previous_name !== item.new_name && <p className="break-words">{item.previous_name} → {item.new_name}</p>}
                  {item.corrected_details?.map((detail) => <p key={detail.key} className="break-words">{detail.key.replace(/_/g, " ")}: {detail.old || "(empty)"} → {detail.new}</p>)}
                  {item.action === "extended" && <p>{item.previous_end ? longDate(item.previous_end) : "No end date"} → {item.new_end ? longDate(item.new_end) : "No end date"}</p>}
                  <p className="whitespace-pre-wrap break-words">{item.reason}</p>
                  <p className="break-all text-xs text-muted-foreground">
                    {new Date(item.occurred_at).toLocaleString()} · {item.actor_id === user?.id ? "You" : item.actor ?? "Former member"} · Previous status {item.previous_status}
                  </p>
                  {item.replacement_serial && item.replacement_token && (
                    item.replacement_serial === certificate.serial_number
                      ? <p className="break-all text-xs">Replaces {item.original_serial}</p>
                      : <Link className="break-all text-sm text-primary underline" to={`/verify/${item.replacement_token}`}>Verify replacement {item.replacement_serial}</Link>
                  )}
                </li>
              ))}
            </ol>
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}
