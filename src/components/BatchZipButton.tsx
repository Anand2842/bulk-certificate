import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { CERTIFICATES_PER_ZIP, saveBatchZip, saveCertificatesZip, type CertificateRecord } from "@/lib/certificate-pdf-source";
import { errorMessage } from "@/lib/utils";

/** Large batches are saved one part at a time, so phones don't run out of memory. */
export function BatchZipButton({ batchId, name, total, label, ...button }: {
  batchId: string; name: string; total: number; label: string;
} & Pick<ButtonProps, "variant" | "size">) {
  const parts = Math.ceil(total / CERTIFICATES_PER_ZIP);
  const [part, setPart] = useState(0);
  const [done, setDone] = useState<string | null>(null);
  const [result, setResult] = useState<{ total: number; failed: CertificateRecord[] } | null>(null);
  const failed = result?.failed ?? [];
  const partLabel = parts > 1 ? ` ${part + 1} of ${parts}` : "";

  async function download(retry?: CertificateRecord[]) {
    setDone("Preparing…");
    const progress = (count: number, size: number) => setDone(`${count} of ${size}`);
    try {
      const saved = retry
        ? await saveCertificatesZip(retry, `${name} retry`, progress)
        : await saveBatchZip(batchId, name, part, progress);
      setResult(saved);
      if (!saved.failed.length && part < parts - 1) setPart(part + 1);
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
          onChange={(event) => { setPart(Number(event.target.value)); setResult(null); }}
          className="h-9 rounded-lg border border-input bg-card px-2 text-sm">
          {Array.from({ length: parts }, (_, index) => (
            <option key={index} value={index}>
              {(index * CERTIFICATES_PER_ZIP + 1).toLocaleString("en-IN")}–{Math.min(total, (index + 1) * CERTIFICATES_PER_ZIP).toLocaleString("en-IN")}
            </option>
          ))}
        </select>
      )}
      <Button {...button} disabled={done !== null || total === 0} aria-label={`Download ZIP${partLabel} for ${name}`} onClick={() => void download()}>
        {done ? <Loader2 className="animate-spin" /> : <Download />} {done ?? `${label}${partLabel}`}
      </Button>
      {result && failed.length > 0 && (
        <span role="alert" className="flex w-full flex-wrap items-center gap-2 text-left text-sm text-destructive">
          <span className="min-w-0 break-words">
            {result.total - failed.length} of {result.total} ready, {failed.length} failed: {failed.slice(0, 5).map((row) => row.recipient_name).join(", ")}
            {failed.length > 5 && ` and ${failed.length - 5} more`}
          </span>
          <Button type="button" variant="outline" size="sm" disabled={done !== null} onClick={() => void download(failed)}>Retry failed</Button>
        </span>
      )}
    </span>
  );
}
