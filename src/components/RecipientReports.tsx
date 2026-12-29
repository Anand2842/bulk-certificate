import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import type { ManagedCertificate } from "@/components/CertificateLifecycleDialog";
import { longDate } from "@/lib/usage";
import { errorMessage } from "@/lib/utils";

/** What recipients say is wrong on their certificates. Shows nothing when there is nothing to answer. */
export function RecipientReports({ organizationId, onManage }: { organizationId: string; onManage: (certificate: ManagedCertificate) => void }) {
  const [error, setError] = useState("");
  const reports = useQuery({
    queryKey: ["certificate-reports", organizationId],
    queryFn: async () => {
      const { data, error: failure } = await supabase.rpc("list_certificate_reports", { _organization_id: organizationId });
      if (failure) throw failure;
      return data;
    },
  });
  if (!reports.data?.length) return null;

  async function resolve(id: string) {
    setError("");
    const { error: failure } = await supabase.rpc("resolve_certificate_report", { _report_id: id });
    if (failure) setError(errorMessage(failure, "Could not save. Try again."));
    void reports.refetch();
  }

  return (
    <section aria-labelledby="recipient-reports" className="workspace-panel p-4 sm:p-5">
      <h2 id="recipient-reports" className="text-xl font-extrabold">Recipients asked for a correction</h2>
      <ul className="mt-2 divide-y">
        {reports.data.map((report) => (
          <li key={report.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
            <div className="min-w-0 flex-1 basis-64">
              <p className="break-words font-semibold">{report.recipient_name}</p>
              <p className="whitespace-pre-wrap break-words">{report.message}</p>
              <p className="break-all text-xs text-muted-foreground">{report.serial_number} · {longDate(report.created_at)}</p>
            </div>
            <div className="flex gap-1">
              <Button variant="outline" size="sm" aria-label={`Open certificate for ${report.recipient_name}`} onClick={() => onManage({ ...report, id: report.certificate_id, organization_id: organizationId })}>Open certificate</Button>
              <Button variant="ghost" size="sm" aria-label={`Mark message from ${report.recipient_name} as done`} onClick={() => void resolve(report.id)}>Done</Button>
            </div>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </section>
  );
}
