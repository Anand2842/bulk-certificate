import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { saveAllRecords } from "@/lib/record-export";
import { errorMessage } from "@/lib/utils";

export function ExportRecordsButton({ organizationId }: { organizationId: string }) {
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      const total = await saveAllRecords(organizationId);
      toast({ title: `Saved a list of ${total.toLocaleString("en-IN")} certificate${total === 1 ? "" : "s"}` });
    } catch (error) {
      toast({ title: "Could not save the list", description: errorMessage(error, "Try again."), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }
  return <Button variant="outline" disabled={busy} onClick={() => { void save(); }}><Download /> {busy ? "Preparing…" : "Export all records"}</Button>;
}
