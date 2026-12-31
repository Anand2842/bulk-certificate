import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import type { ManagedCertificate } from "@/components/CertificateLifecycleDialog";
import { NamePreview } from "@/components/NamePreview";
import { longDate } from "@/lib/usage";
import { errorMessage } from "@/lib/utils";

/** What recipients say is wrong on their certificates. Shows nothing when there is nothing to answer. */
export function RecipientReports({ organizationId, onManage }: { organizationId: string; onManage: (certificate: ManagedCertificate) => void }) {
  const [notice, setNotice] = useState("");
  const reports = useQuery({
    queryKey: ["certificate-reports", organizationId],
    queryFn: async () => {
      const { data, error: failure } = await supabase.rpc("list_certificate_reports", { _organization_id: organizationId });
      if (failure) throw failure;
      return data;
    },
  });
  if (!reports.data?.length) return notice ? <p role="status" className="workspace-panel p-4 text-sm">{notice}</p> : null;

  return (
    <section aria-labelledby="recipient-reports" className="workspace-panel p-4 sm:p-5">
      <h2 id="recipient-reports" className="text-xl font-extrabold">Recipients asked for a correction</h2>
      {notice && <p role="status" className="mt-1 text-sm font-semibold">{notice}</p>}
      <ul className="mt-2 divide-y">
        {reports.data.map((report) => (
          <Report key={report.id} report={report} onManage={() => onManage({ ...report, id: report.certificate_id, organization_id: organizationId })}
            onAnswered={(text) => { setNotice(text); void reports.refetch(); }} />
        ))}
      </ul>
    </section>
  );
}

function Report({ report, onManage, onAnswered }: {
  report: { id: string; certificate_id: string; recipient_name: string; serial_number: string; message: string; created_at: string; requested_name: string | null; status: string };
  onManage: () => void; onAnswered: (notice: string) => void;
}) {
  const [answer, setAnswer] = useState<"approve" | "decline" | null>(null);
  const [name, setName] = useState(report.requested_name ?? report.recipient_name);
  const [reply, setReply] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(crypto.randomUUID()); // pressing twice still corrects once
  const canApprove = report.status === "active";

  async function send(approve: boolean) {
    setSaving(true);
    setError("");
    const { data: told, error: failure } = await supabase.rpc("answer_certificate_report", {
      _report_id: report.id, _approve: approve, _name: name, _reply: reply, _request_id: request.current,
    });
    setSaving(false);
    if (failure) return setError(errorMessage(failure, "Could not save. Try again."));
    onAnswered(`${approve ? `Corrected to ${name}.` : "Request declined."} ${told ? "The recipient will get an email." : "The recipient was not emailed, so please tell them."}`);
  }

  return (
    <li className="space-y-3 py-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <p className="break-words font-semibold">{report.recipient_name}{report.requested_name && ` → ${report.requested_name}`}</p>
          <p className="whitespace-pre-wrap break-words">{report.message}</p>
          <p className="break-all text-xs text-muted-foreground">{report.serial_number} · {longDate(report.created_at)}</p>
        </div>
        {!answer && (
          <div className="flex flex-wrap gap-1">
            {canApprove && <Button size="sm" aria-label={`Correct the name for ${report.recipient_name}`} onClick={() => setAnswer("approve")}>Correct name</Button>}
            <Button variant="outline" size="sm" aria-label={`Decline the request from ${report.recipient_name}`} onClick={() => setAnswer("decline")}>Decline</Button>
            <Button variant="ghost" size="sm" aria-label={`Open certificate for ${report.recipient_name}`} onClick={onManage}>Open certificate</Button>
          </div>
        )}
      </div>
      {answer && (
        <form className="space-y-3 rounded-xl border p-3" onSubmit={(event) => { event.preventDefault(); void send(answer === "approve"); }}>
          {answer === "approve" && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor={`name-${report.id}`}>Name on the certificate</Label>
                <Input id={`name-${report.id}`} required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} />
              </div>
              <NamePreview certificateId={report.certificate_id} name={name} />
              <p className="text-muted-foreground">The code, QR code and link stay the same, and it is free. Printed copies won’t change.</p>
            </>
          )}
          <div className="space-y-1.5">
            <Label htmlFor={`reply-${report.id}`}>{answer === "approve" ? "Message to the recipient (optional)" : "Tell the recipient why"}</Label>
            <Input id={`reply-${report.id}`} required={answer === "decline"} maxLength={500} value={reply} onChange={(event) => setReply(event.target.value)} />
          </div>
          {error && <p role="alert" className="text-destructive">{error}</p>}
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => { setAnswer(null); setError(""); }}>Back</Button>
            <Button type="submit" size="sm" disabled={saving || (answer === "approve" ? !name.trim() : !reply.trim())}>
              {saving ? "Saving…" : answer === "approve" ? "Save the correct name" : "Decline and tell them"}
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}
