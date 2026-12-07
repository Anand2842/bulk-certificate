import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveCertificateFile } from "@/lib/certificate-download";
import { downloadPrintFile, loadPrintPressExport, printAssetPath, queuePrintPressExport, uploadPrintFile } from "@/lib/print-desk";
import { MAX_PRINT_PROFILE_BYTES, validatePrintProfile } from "@/lib/print-icc.mjs";
import type { PrintOrder, PrintPressExport as PressExport, PrintProof } from "@/lib/print-types";

const active = (job?: PressExport | null) =>
  job?.status === "queued" || job?.status === "rendering" || job?.status === "uploading";

const statusLabel: Record<PressExport["status"], string> = {
  queued: "Queued", rendering: "Converting to CMYK", uploading: "Uploading",
  succeeded: "PDF/X-4 ready", failed: "Export failed",
};

const errorLabel: Record<NonNullable<PressExport["last_error"]>, string> = {
  render: "Conversion failed. Check the profile with your printer.",
  storage: "Private file transfer failed. Retry export.",
  profile: "Choose a valid CMYK output profile from your printer.",
  preflight: "Export failed preflight. Check the source PDF and printer profile.",
  approval: "Released proof or workspace access changed.",
  interrupted: "Worker stopped before finishing. Retry export.",
};

export function PrintPressExport({ order, proof, canManage }: {
  order: PrintOrder; proof: PrintProof; canManage: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const query = useQuery({
    queryKey: ["print-press-export", proof.id], queryFn: () => loadPrintPressExport(proof.id), enabled: open,
    refetchInterval: (result) => open && active(result.state.data) ? 3000 : false,
  });
  const job = query.data;

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Press export action failed.");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const profile = new FormData(form).get("profile");
    void run(async () => {
      if (!(profile instanceof File) || profile.size > MAX_PRINT_PROFILE_BYTES) {
        throw new Error("Choose a printer ICC profile up to 16 MB.");
      }
      const bytes = await profile.arrayBuffer();
      validatePrintProfile(bytes);
      const path = printAssetPath(order, "icc", "icc");
      await uploadPrintFile(path, new Blob([bytes], { type: "application/octet-stream" }));
      await queuePrintPressExport(order.id, proof.id, path, Array.from(profile.name).slice(0, 180).join(""));
      form.reset();
      await query.refetch();
    });
  }

  const output = job?.output_path;
  const retry = job?.status === "failed" && job.last_error !== "profile" && job.last_error !== "preflight";

  return (
    <details className="w-full rounded-md border px-3 py-2" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-semibold">PDF/X-4 CMYK</summary>
      {open && <div className="mt-3 space-y-3 text-sm">
        {query.isPending && <p role="status">Loading export…</p>}
        {query.error && <div className="flex items-center gap-2">
          <p role="alert" className="text-destructive">Could not load export status.</p>
          <Button size="sm" variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>Refresh</Button>
        </div>}
        {job && <p role="status" className="break-words">
          {statusLabel[job.status]} · {job.pages_total} pages · {job.profile_name}
        </p>}
        {job?.status === "failed" && job.last_error && <p role="alert" className="text-destructive">{errorLabel[job.last_error]}</p>}
        {output && <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => {
          saveCertificateFile(await downloadPrintFile(output), `press-v${proof.version}-pdfx4.pdf`);
        })}><Download /> Download PDF/X-4</Button>}
        {canManage && !query.isPending && !query.error && !active(job) && <>
          <form className="space-y-2" onSubmit={submit} aria-label="Create PDF/X-4 export">
            <label htmlFor={`profile-${proof.id}`} className="font-medium">Printer-supplied CMYK ICC profile</label>
            <div className="flex flex-wrap gap-2">
              <Input id={`profile-${proof.id}`} name="profile" type="file" accept=".icc,.icm" required disabled={busy}
                className="h-auto min-w-0 flex-1" />
              <Button size="sm" type="submit" disabled={busy}>Create PDF/X-4</Button>
            </div>
          </form>
          {retry && <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => {
            await queuePrintPressExport(order.id, proof.id, job.profile_path, job.profile_name);
            await query.refetch();
          })}>Retry with same profile</Button>}
        </>}
        {busy && <p role="status" className="text-muted-foreground">Working…</p>}
        {!canManage && !job && !query.isPending && !query.error && <p className="text-muted-foreground">No PDF/X-4 export yet.</p>}
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </div>}
    </details>
  );
}
