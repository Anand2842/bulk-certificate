import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { count, longDate, usageKey } from "@/lib/usage";
import { errorMessage } from "@/lib/utils";

const opensBefore = 60 * 86_400_000;

/** Adds a year of verification, for one certificate from the balance each. Opens 60 days before the end date. */
export function ExtendValidity({ kind, id, quantity, until, onExtended }: {
  kind: "certificate" | "batch" | "print_order";
  id: string;
  quantity: number;
  until: string;
  onExtended: () => void;
}) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const ends = Date.parse(until);
  const ended = ends <= Date.now();

  async function extend() {
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("extend_validity", { _kind: kind, _id: id });
      if (error) throw error;
      toast({ title: data ? `${count(data)} extended by a year` : "Already extended" });
      void queryClient.invalidateQueries({ queryKey: [usageKey] });
      onExtended();
    } catch (error) {
      toast({ title: "Could not extend", description: errorMessage(error, "Try again in a moment."), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span className={ended ? "text-destructive" : "text-muted-foreground"}>{ended ? "Verification ended on" : "Can be verified until"} {longDate(until)}</span>
      {ends - Date.now() < opensBefore && (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void extend()}>
          {busy ? "Extending…" : `Extend a year · ${count(quantity, "credit")}`}
        </Button>
      )}
    </div>
  );
}
