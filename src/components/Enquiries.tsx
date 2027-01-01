import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import Papa from "papaparse";
import { Download, MessageCircle, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { saveCertificateFile } from "@/lib/certificate-download";
import { errorMessage } from "@/lib/utils";

type Lead = Database["public"]["Functions"]["list_scan_leads"]["Returns"][number];
export const leadStatuses: Record<string, string> = { new: "New", contacted: "Contacted", admitted: "Admitted", not_interested: "Not interested" };
const when = (value: string) => new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
const PAGE = 500; // a page can hold more, because enquiries that share one time are never split

async function leadsBefore(organizationId: string, status: string, before?: string) {
  const { data, error } = await supabase.rpc("list_scan_leads", { _organization_id: organizationId, _status: status || undefined, _before: before });
  if (error) throw error;
  return data;
}

/** People who asked about an offer, or to renew a certificate, from the verification page. */
export default function Enquiries({ organizationId }: { organizationId: string }) {
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");
  const leads = useInfiniteQuery({
    queryKey: ["scan-leads", organizationId, status],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => leadsBefore(organizationId, status, pageParam),
    getNextPageParam: (page) => page.length >= PAGE ? page[page.length - 1].created_at : undefined,
  });
  const rows = leads.data?.pages.flat() ?? [];

  async function setLead(id: string, next: string) {
    setError("");
    const { error: failure } = await supabase.rpc("set_scan_lead_status", { _id: id, _status: next });
    if (failure) setError(errorMessage(failure, "Could not save. Try again."));
    await leads.refetch();
  }

  async function save() {
    setSaving(true);
    setError("");
    setSaved("");
    try {
      const all: Lead[] = [];
      for (;;) {
        const page = await leadsBefore(organizationId, status, all[all.length - 1]?.created_at);
        all.push(...page);
        if (page.length < PAGE) break;
      }
      const csv = Papa.unparse([["Received", "Name", "Mobile", "Status", "Offer", "Batch", "Course", "Certificate number", "Agreed to", "Check this number", "Version", "Enquiry ID"],
        ...all.map((lead) => [when(lead.created_at), lead.name, `+${lead.phone}`, leadStatuses[lead.status], lead.headline, lead.batch, lead.course, lead.serial_number, lead.consent, lead.doubtful ? "Yes" : "", lead.offer_id ? (lead.variant === "b" ? "Second" : "First") : "", lead.id])],
      { escapeFormulae: true });
      saveCertificateFile(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }), "enquiries.csv");
      setSaved(`Saved ${all.length.toLocaleString("en-IN")} ${all.length === 1 ? "enquiry" : "enquiries"}.`);
    } catch (failure) {
      setError(errorMessage(failure, "Could not save the list. Try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label="Enquiries" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <select aria-label="Show enquiries" value={status} onChange={(event) => setStatus(event.target.value)} className="h-11 rounded-lg border bg-card px-3 text-sm">
          <option value="">All enquiries</option>
          {Object.entries(leadStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <Button variant="outline" disabled={saving || !rows.length} onClick={() => void save()}><Download /> {saving ? "Preparing…" : "Save as CSV"}</Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {saved && <p role="status" className="text-sm">{saved}</p>}
      <div className="workspace-panel divide-y">
        {leads.isPending ? <p role="status" className="p-6 text-sm text-muted-foreground">Loading enquiries…</p>
          : leads.isError ? <p role="alert" className="p-6 text-sm">Could not load enquiries. <Button variant="outline" size="sm" onClick={() => void leads.refetch()}>Try again</Button></p>
          : !rows.length ? <p className="p-6 text-sm text-muted-foreground">People who answer your offer will appear here.</p>
          : rows.map((lead) => (
            <article key={lead.id} aria-label={lead.name} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm sm:px-5">
              <div className="min-w-0 flex-1 basis-60">
                <p className="break-words font-semibold">{lead.name}</p>
                <p className="break-words text-muted-foreground">{lead.headline} · {when(lead.created_at)}</p>
                <p className="break-words text-xs text-muted-foreground">{["From certificate", lead.serial_number, lead.course ?? lead.batch].filter(Boolean).join(" · ")}</p>
                {lead.doubtful && <p className="text-xs text-destructive">Check this number before you call. It looks mistyped or was used with another name.</p>}
                {((lead.history as { status: string; at: string }[] | null) ?? []).length > 1 && (
                  <details className="mt-1 text-xs text-muted-foreground"><summary className="cursor-pointer">History</summary>
                    <ol>{(lead.history as { status: string; at: string }[]).map((change, index) => <li key={index}>{leadStatuses[change.status]} · {when(change.at)}</li>)}</ol>
                  </details>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <Button variant="outline" size="sm" asChild><a href={`tel:+${lead.phone}`}><Phone /> +{lead.phone}</a></Button>
                <Button variant="outline" size="icon" asChild><a href={`https://wa.me/${lead.phone}`} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${lead.name}`}><MessageCircle /></a></Button>
                <select aria-label={`Status for ${lead.name}`} value={lead.status} onChange={(event) => void setLead(lead.id, event.target.value)} className="h-9 rounded-lg border bg-card px-2 text-sm">
                  {Object.entries(leadStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </div>
            </article>
          ))}
      </div>
      {leads.hasNextPage && <Button variant="outline" disabled={leads.isFetchingNextPage} onClick={() => void leads.fetchNextPage()}>Show older enquiries</Button>}
      <p className="text-xs text-muted-foreground">Contact people only about what they asked. Names and numbers are removed after 24 months.</p>
    </section>
  );
}
