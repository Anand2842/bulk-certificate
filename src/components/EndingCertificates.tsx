import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExtendForm } from "@/components/ExtendForm";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { count, longDate } from "@/lib/usage";
import { errorMessage } from "@/lib/utils";

/** Certificates whose validity has ended or is about to, to extend one, several or a whole batch. */
export function EndingCertificates({ organizationId, onChanged }: { organizationId: string; onChanged: () => void }) {
  const [days, setDays] = useState(30);
  const [picked, setPicked] = useState<string[]>([]);
  const [extending, setExtending] = useState<{ batchId: string; name: string } | "picked" | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const ending = useQuery({
    queryKey: ["ending-certificates", organizationId, days],
    queryFn: async () => {
      const { data, error: failure } = await supabase.rpc("list_ending_certificates", { _organization_id: organizationId, _days: days });
      if (failure) throw failure;
      return data;
    },
  });
  const rows = ending.data ?? [];
  const batches = [...new Map(rows.filter(({ batch_id }) => batch_id).map((row) => [row.batch_id, row])).values()];

  async function autoExtend(batchId: string, months: string) {
    setError("");
    const { error: failure } = await supabase.rpc("set_auto_extend", { _batch_id: batchId, _months: (months ? Number(months) : null) as number });
    if (failure) setError(errorMessage(failure, "Could not save. Try again."));
    void ending.refetch();
  }

  return (
    <section aria-labelledby="ending-heading" className="workspace-panel space-y-4 p-4 text-sm sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 id="ending-heading" className="text-lg font-extrabold">Validity ending</h2><p className="text-muted-foreground">Extending is free and keeps the same QR code. Every certificate can still be checked after its validity ends.</p></div>
        <select aria-label="How soon" value={days} onChange={(event) => { setDays(Number(event.target.value)); setPicked([]); }} className="h-11 rounded-lg border bg-card px-3">
          {[7, 30, 90, 365].map((value) => <option key={value} value={value}>In the next {value} days</option>)}
        </select>
      </div>
      {notice && <p role="status" className="font-semibold">{notice}</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {extending && (
        <div className="space-y-2">
          <p className="font-semibold">{extending === "picked" ? `Extend ${count(picked.length)}` : `Extend every certificate in ${extending.name}`}</p>
          <ExtendForm organizationId={organizationId} {...(extending === "picked" ? { certificateIds: picked } : { batchId: extending.batchId })} onCancel={() => setExtending(null)}
            onDone={(changed) => { setExtending(null); setPicked([]); setNotice(changed ? `${count(changed)} extended.` : "Nothing changed. The new date must be later than the current one."); void ending.refetch(); onChanged(); }} />
        </div>
      )}
      {ending.isPending ? <p role="status" className="text-muted-foreground">Loading…</p> : ending.isError ? <p role="alert">Could not load these certificates. <Button size="sm" variant="outline" onClick={() => void ending.refetch()}>Try again</Button></p>
        : !rows.length ? <p className="text-muted-foreground">Nothing ends in this time.</p> : !extending && (
          <>
            <ul className="divide-y">{batches.map((batch) => (
              <li key={batch.batch_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0 break-words font-semibold">{batch.batch_name}</span>
                <span className="flex flex-wrap items-center gap-2">
                  <select aria-label={`Extend ${batch.batch_name} automatically`} className="h-9 rounded-lg border bg-card px-2" value={batch.auto_extend_months ?? ""} onChange={(event) => void autoExtend(batch.batch_id, event.target.value)}>
                    <option value="">Do not extend automatically</option>{[...new Set([3, 6, 12, 24, 36, ...(batch.auto_extend_months ? [batch.auto_extend_months] : [])])].sort((a, b) => a - b).map((months) => <option key={months} value={months}>Add {months} months each time</option>)}
                  </select>
                  <Button size="sm" variant="outline" onClick={() => setExtending({ batchId: batch.batch_id, name: batch.batch_name })}>Extend whole batch</Button>
                </span>
              </li>
            ))}</ul>
            <div className="space-y-2 border-t pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2"><input type="checkbox" checked={picked.length === rows.length} onChange={(event) => setPicked(event.target.checked ? rows.map(({ id }) => id) : [])} /> Choose all {rows.length}</label>
                <Button size="sm" disabled={!picked.length} onClick={() => setExtending("picked")}>Extend {count(picked.length)}</Button>
              </div>
              <ul className="max-h-96 divide-y overflow-auto rounded-xl border">{rows.map((row) => (
                <li key={row.id}><label className="flex items-center gap-3 px-3 py-2"><input type="checkbox" checked={picked.includes(row.id)} onChange={(event) => setPicked(event.target.checked ? [...picked, row.id] : picked.filter((id) => id !== row.id))} />
                  <span className="min-w-0"><span className="block break-words font-medium">{row.recipient_name}</span><span className="block break-all text-xs text-muted-foreground">{row.serial_number} · {new Date(row.valid_until) < new Date() ? "ended" : "ends"} {longDate(row.valid_until)}</span></span></label></li>
              ))}</ul>
              {rows.length === 500 && <p className="text-xs text-muted-foreground">Showing the first 500. Extend a whole batch to include the rest.</p>}
            </div>
          </>
        )}
    </section>
  );
}
