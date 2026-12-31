import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { sanitizeText } from "@/lib/certificate-layout";

/** The certificate as it will look with this name, before anything is saved. */
export function NamePreview({ certificateId, name }: { certificateId: string; name: string }) {
  const [picture, setPicture] = useState<{ name: string; url: string }>();
  const [state, setState] = useState<"idle" | "drawing" | "failed">("idle");
  const wanted = sanitizeText(name).trim();
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture.url); }, [picture]);

  async function draw() {
    setState("drawing");
    try {
      const [{ certificatePdfSource, certificateRecordColumns }, { drawPdf }] = await Promise.all([import("@/lib/certificate-pdf-source"), import("@/lib/pdf-picture")]);
      const { data, error } = await supabase.from("certificates").select(certificateRecordColumns).eq("id", certificateId).single();
      if (error) throw error;
      const pdf = await certificatePdfSource()({ ...data, recipient_name: wanted, pdf_url: null });
      const [canvas] = await drawPdf(await pdf.arrayBuffer(), { side: 1000 });
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Could not draw this certificate.");
      setPicture({ name: wanted, url: URL.createObjectURL(blob) });
      setState("idle");
    } catch {
      setState("failed");
    }
  }

  const current = picture?.name === wanted ? picture : undefined;
  return (
    <div className="space-y-2">
      {current ? <img src={current.url} alt={`Preview of the certificate for ${wanted}`} className="max-h-64 w-full rounded-lg border object-contain" />
        : <Button type="button" variant="outline" size="sm" disabled={!wanted || state === "drawing"} onClick={() => void draw()}>{state === "drawing" ? "Drawing…" : "Preview"}</Button>}
      {state === "failed" && <p role="alert" className="text-sm text-destructive">Could not draw a preview. The name can still be saved.</p>}
    </div>
  );
}
