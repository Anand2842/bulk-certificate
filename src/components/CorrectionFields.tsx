import { useQuery } from "@tanstack/react-query";
import { NamePreview } from "@/components/NamePreview";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { sanitizeText } from "@/lib/certificate-layout";
import { correctableDetails } from "@/lib/correctable-details";

/** The name and the other details of one certificate, to correct, with a preview. `details` holds only what was changed. */
export function CorrectionFields({ certificateId, name, onName, details, onDetails, disabled }: {
  certificateId: string; name: string; onName: (name: string) => void;
  details: Record<string, string>; onDetails: (details: Record<string, string>) => void; disabled?: boolean;
}) {
  const saved = useQuery({
    queryKey: ["certificate-details", certificateId],
    gcTime: 0, // always the record as it is now
    queryFn: async () => {
      const { data, error } = await supabase.from("certificates").select("recipient_name, recipient_data, batch_id, template_id").eq("id", certificateId).single();
      if (error) throw error;
      const design = data.batch_id ? await supabase.from("certificate_batch_designs").select("render_config").eq("batch_id", data.batch_id).eq("template_id", data.template_id).maybeSingle() : null;
      return correctableDetails(data.recipient_name, data.recipient_data, design?.data?.render_config);
    },
  });

  function change(key: string, old: string, value: string) {
    const { [key]: _, ...others } = details;
    onDetails(sanitizeText(value).trim() === old.trim() ? others : { ...others, [key]: value });
  }

  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor={`name-${certificateId}`}>Name on the certificate</Label>
        <Input id={`name-${certificateId}`} required maxLength={200} value={name} disabled={disabled} autoComplete="off"
          aria-describedby={`name-help-${certificateId}`} onChange={(event) => onName(event.target.value)} />
        <p id={`name-help-${certificateId}`} className="text-xs text-muted-foreground">For the same person only, up to 3 corrections. If it went to the wrong person, revoke it and issue a new one.</p>
      </div>
      {saved.isPending && <p role="status" className="text-sm text-muted-foreground">Loading the other details…</p>}
      {saved.isError && <p role="alert" className="text-sm text-destructive">Could not load the other details. The name can still be corrected.</p>}
      {saved.data?.map(({ key, label, value }) => (
        <div key={key} className="space-y-1.5">
          <Label htmlFor={`${key}-${certificateId}`} className="first-letter:uppercase">{label}</Label>
          <Input id={`${key}-${certificateId}`} required={Boolean(value)} maxLength={500} value={details[key] ?? value} disabled={disabled} autoComplete="off"
            onChange={(event) => change(key, value, event.target.value)} />
        </div>
      ))}
      <NamePreview certificateId={certificateId} name={name} details={details} />
      <p className="text-sm font-semibold">Printed copies won’t change.</p>
    </>
  );
}
