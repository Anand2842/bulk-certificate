import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { endOfDay, indiaDay } from "@/lib/features";
import { errorMessage } from "@/lib/utils";

/** Moves the end date later, or removes it. Free, and the QR code and link stay the same. */
export function ExtendForm({ organizationId, certificateIds, batchId, onDone, onCancel }: {
  organizationId: string; certificateIds?: string[]; batchId?: string; onDone: (changed: number) => void; onCancel: () => void;
}) {
  const id = useId();
  const [day, setDay] = useState(indiaDay(365));
  const [never, setNever] = useState(false);
  const [reason, setReason] = useState("Validity extended");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    const { data, error: failure } = await supabase.rpc("extend_certificates", {
      // No end date at all is NULL, which the generated type leaves out.
      _organization_id: organizationId, _until: (never ? null : endOfDay(day)) as string, _reason: reason,
      ...(batchId ? { _batch_id: batchId } : { _certificate_ids: certificateIds }),
    });
    setSaving(false);
    if (failure) setError(errorMessage(failure, "Could not change the end date. Try again."));
    else onDone(data);
  }

  return (
    <form onSubmit={(event) => void save(event)} className="space-y-3 rounded-xl border p-3">
      <p className="text-sm text-muted-foreground">Free, and the code, QR code and link stay the same. Copies already printed keep the old date. A certificate can be checked for life, whether or not its validity has ended.</p>
      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-day`}>New end date</Label>
          <Input id={`${id}-day`} type="date" className="w-44" required={!never} disabled={never || saving} min={indiaDay(1)} value={day} onChange={(event) => setDay(event.target.value)} />
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={never} onChange={(event) => setNever(event.target.checked)} /> No end date</label>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-reason`}>Reason</Label>
        <Input id={`${id}-reason`} required maxLength={500} disabled={saving} value={reason} onChange={(event) => setReason(event.target.value)} />
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>Back</Button>
        <Button type="submit" disabled={saving || !reason.trim()}>{saving ? "Saving…" : "Extend validity"}</Button>
      </div>
    </form>
  );
}
