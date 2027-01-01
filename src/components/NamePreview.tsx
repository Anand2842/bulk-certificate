import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { sanitizeText } from "@/lib/certificate-layout";

/** Saving corrects exact copies of the name too, so the preview shows them corrected. */
const followName = (data: unknown, old: string, name: string) =>
  Object.fromEntries(Object.entries((data ?? {}) as Record<string, string>).map(([key, value]) => [key, value === old ? name : value]));

/** The certificate as it will look with this name and these details, before anything is saved. */
export function NamePreview({ certificateId, name, details }: { certificateId: string; name: string; details: Record<string, string> }) {
  const [picture, setPicture] = useState<{ key: string; url: string }>();
  const [state, setState] = useState<"idle" | "drawing" | "failed">("idle");
  const wanted = sanitizeText(name).trim();
  const key = JSON.stringify([wanted, details]);
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture.url); }, [picture]);

  async function draw() {
    setState("drawing");
    try {
      const [{ certificatePdfSource, certificateRecordColumns }, { drawPdf }] = await Promise.all([import("@/lib/certificate-pdf-source"), import("@/lib/pdf-picture")]);
      const { data, error } = await supabase.from("certificates").select(certificateRecordColumns).eq("id", certificateId).single();
      if (error) throw error;
      const pdf = await certificatePdfSource()({ ...data, recipient_name: wanted, recipient_data: { ...followName(data.recipient_data, data.recipient_name, wanted), ...details }, pdf_url: null });
      const [canvas] = await drawPdf(await pdf.arrayBuffer(), { side: 1000 });
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Could not draw this certificate.");
      setPicture({ key, url: URL.createObjectURL(blob) });
      setState("idle");
    } catch {
      setState("failed");
    }
  }

  const current = picture?.key === key ? picture : undefined;
  return (
    <div className="space-y-2">
      {current ? <img src={current.url} alt={`Preview of the certificate for ${wanted}`} className="max-h-64 w-full rounded-lg border object-contain" />
        : <Button type="button" variant="outline" size="sm" disabled={!wanted || state === "drawing"} onClick={() => void draw()}>{state === "drawing" ? "Drawing…" : "Preview"}</Button>}
      {state === "failed" && <p role="alert" className="text-sm text-destructive">Could not draw a preview. You can still save the correction.</p>}
    </div>
  );
}
