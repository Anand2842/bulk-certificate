import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { CERTIFICATES_PER_ZIP, saveBatchZip } from "@/lib/certificate-pdf-source";
import { errorMessage } from "@/lib/utils";

/** Large batches are saved one part at a time, so phones don't run out of memory. */
export function BatchZipButton({ batchId, name, total, label, ...button }: {
  batchId: string; name: string; total: number; label: string;
} & Pick<ButtonProps, "variant" | "size">) {
  const parts = Math.ceil(total / CERTIFICATES_PER_ZIP);
  const [part, setPart] = useState(0);
  const [done, setDone] = useState<string | null>(null);

  async function download() {
    setDone("Preparing…");
    try {
      await saveBatchZip(batchId, name, part, (count, size) => setDone(`${count} of ${size}`));
      if (part < parts - 1) setPart(part + 1);
    } catch (error) {
      toast({
        title: "Could not make the ZIP",
        description: errorMessage(error, "Try again in a moment."),
        variant: "destructive",
      });
    } finally {
      setDone(null);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {parts > 1 && (
        <select aria-label={`Certificates to download from ${name}`} value={part} disabled={done !== null}
          onChange={(event) => setPart(Number(event.target.value))}
          className="h-9 rounded-lg border border-input bg-card px-2 text-sm">
          {Array.from({ length: parts }, (_, index) => (
            <option key={index} value={index}>
              {(index * CERTIFICATES_PER_ZIP + 1).toLocaleString("en-IN")}–{Math.min(total, (index + 1) * CERTIFICATES_PER_ZIP).toLocaleString("en-IN")}
            </option>
          ))}
        </select>
      )}
      <Button {...button} disabled={done !== null || total === 0} aria-label={`Download ZIP for ${name}`} onClick={() => void download()}>
        {done ? <Loader2 className="animate-spin" /> : <Download />} {done ?? label}
      </Button>
    </span>
  );
}
