import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import Papa from "papaparse";
import { Copy, Download, Loader2 } from "lucide-react";
import { copyText } from "@/components/LinkedInShare";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { saveCertificateFile } from "@/lib/certificate-download";
import { batchCertificates, batchPart, CERTIFICATES_PER_ZIP, saveCertificatesZip, type CertificateRecord } from "@/lib/certificate-pdf-source";
import { useFeatures } from "@/lib/features";
import { saveAllRecords } from "@/lib/record-export";
import { count, longDate } from "@/lib/usage";
import { errorMessage } from "@/lib/utils";
import { certificateShareLink, verifyOrigin } from "@/lib/verify-link";

const formats = {
  pdf: { label: "PDF files in a ZIP", growth: false }, png: { label: "PNG pictures in a ZIP", growth: true }, print: { label: "One PDF for a printer", growth: true },
  records: { label: "Records as a spreadsheet", growth: false }, links: { label: "Verification links as a spreadsheet", growth: false },
} as const;
type Format = keyof typeof formats;
type Batch = { id: string; name: string; generated_count: number };

/** Everything that can be saved from one batch. A large batch is saved in files of 500, and carries on where it stopped. */
export function ExportDialog({ organizationId, batch, growth, canShare, onClose }: { organizationId: string; batch: Batch; growth: boolean; canShare: boolean; onClose: () => void }) {
  const features = useFeatures();
  const [format, setFormat] = useState<Format>("pdf");
  const [folder, setFolder] = useState("");
  const [progress, setProgress] = useState<string | null>(null);
  const [failed, setFailed] = useState<CertificateRecord[]>([]);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  const parts = Math.ceil(batch.generated_count / CERTIFICATES_PER_ZIP);
  const memory = `export:${batch.id}:${format}:${folder}`;
  const [next, setNext] = useState(0);
  useEffect(() => { setNext(Math.min(Number(localStorage.getItem(memory)) || 0, parts - 1)); }, [memory, parts]);
  const columns = useQuery({
    queryKey: ["batch-columns", batch.id],
    queryFn: async () => Object.keys(((await batchCertificates(batch.id, 0, 1))[0]?.recipient_data ?? {}) as Record<string, string>),
  });
  const zip = format === "pdf" || format === "png" || format === "print" ? format : null;
  const log = (event: string) => { void supabase.rpc("log_report_event", { _organization_id: organizationId, _event: event }).then(() => {}); };

  async function run(action: () => Promise<string>) {
    setMessage(undefined);
    setProgress("Preparing…");
    try {
      setMessage({ text: await action() });
    } catch (error) {
      setMessage({ text: `${errorMessage(error, "Could not finish.")} Files already saved are complete. Start again to carry on.`, error: true });
    } finally {
      setProgress(null);
    }
  }

  const start = (from: number) => run(async () => {
    log("export_started");
    if (format === "records") {
      const total = await saveAllRecords(organizationId, batch);
      log("export_completed");
      return `Saved a list of ${count(total)}.`;
    }
    if (!zip) {
      const rows: string[][] = [];
      for (let offset = 0; ; offset += CERTIFICATES_PER_ZIP) {
        const page = await batchCertificates(batch.id, offset, CERTIFICATES_PER_ZIP);
        rows.push(...page.map((row) => [row.recipient_name, row.serial_number, row.status, certificateShareLink(verifyOrigin(), row.verification_token)]));
        if (page.length < CERTIFICATES_PER_ZIP) break;
      }
      const csv = Papa.unparse([["Name", "Certificate number", "Status", "Verification link"], ...rows], { escapeFormulae: true });
      saveCertificateFile(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }), `${batch.name.replace(/\s+/g, "_")}_links.csv`);
      log("export_completed");
      return `Saved ${count(rows.length, "link")}.`;
    }
    const missing: CertificateRecord[] = [];
    let saved = 0;
    for (let part = from; part < parts; part++) {
      const certificates = await batchPart(batch.id, part);
      if (!certificates.length) continue; // every one of these was revoked or replaced
      const result = await saveCertificatesZip(certificates, batch.name, (done, total) => setProgress(`${parts > 1 ? `File ${part + 1} of ${parts}: ` : ""}${done} of ${total}`),
        part * CERTIFICATES_PER_ZIP + 1, { format: zip, folder: folder || undefined });
      saved += result.total - result.failed.length;
      missing.push(...result.failed);
      setFailed([...missing]);
      setNext(part + 1);
      localStorage.setItem(memory, String(part + 1));
    }
    localStorage.removeItem(memory);
    setNext(0);
    if (!saved && !missing.length) return "Every certificate here has been revoked or replaced.";
    if (missing.length) return `Not complete: ${count(saved)} saved, ${missing.length} could not be made.`;
    log("export_completed");
    return `Saved ${count(saved)}${from ? " in the remaining files" : ""}. Revoked and replaced certificates are left out.`;
  });
  const retry = () => run(async () => {
    const result = await saveCertificatesZip(failed, `${batch.name} retry`, (done, total) => setProgress(`${done} of ${total}`), 1, { format: zip ?? "pdf", folder: folder || undefined });
    setFailed(result.failed);
    if (!result.failed.length) log("export_completed");
    return result.failed.length ? `${result.failed.length} still could not be made.` : "The rest are saved. Your export is complete.";
  });

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !progress) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto text-left sm:max-w-xl">
        <DialogHeader className="pr-6 text-left"><DialogTitle className="break-words">Export {batch.name}</DialogTitle>
          <DialogDescription>Files are made on this device and saved to your downloads. Keep this page open until it finishes.</DialogDescription></DialogHeader>
        <fieldset className="space-y-2 text-sm" disabled={progress !== null}><legend className="sr-only">What to save</legend>
          {(Object.keys(formats) as Format[]).map((value) => (
            <label key={value} className="flex items-center gap-2"><input type="radio" name="format" checked={format === value} disabled={formats[value].growth && !growth} onChange={() => { setFormat(value); setFailed([]); setMessage(undefined); }} />
              {formats[value].label}{formats[value].growth && !growth && <span className="text-muted-foreground">Growth plan</span>}</label>
          ))}
        </fieldset>
        {(format === "pdf" || format === "png") && Boolean(columns.data?.length) && (
          <div className="space-y-1.5"><Label htmlFor="export-folder">Folders</Label>
            <select id="export-folder" value={folder} disabled={progress !== null} onChange={(event) => setFolder(event.target.value)} className="h-11 w-full rounded-lg border bg-card px-3 text-sm">
              <option value="">No folders</option>{columns.data?.map((name) => <option key={name} value={name}>A folder for each {name}</option>)}
            </select></div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button disabled={progress !== null} onClick={() => void start(zip ? next : 0)}>{progress ? <Loader2 className="animate-spin" /> : <Download />} {progress ?? (zip && next ? `Carry on from file ${next + 1} of ${parts}` : "Save")}</Button>
          {zip && next > 0 && !progress && <Button variant="outline" onClick={() => void start(0)}>Start from the beginning</Button>}
          {failed.length > 0 && !progress && <Button variant="outline" onClick={() => void retry()}>Try the {failed.length} again</Button>}
        </div>
        {zip && parts > 1 && !progress && <p className="text-xs text-muted-foreground">This batch is saved as {parts} files. If your browser asks, allow it to save several files.</p>}
        {failed.length > 0 && <p className="break-words text-sm">Could not be made: {failed.slice(0, 5).map((row) => row.recipient_name).join(", ")}{failed.length > 5 && ` and ${failed.length - 5} more`}</p>}
        {message && <p role={message.error ? "alert" : "status"} className={`text-sm ${message.error ? "text-destructive" : "font-semibold"}`}>{message.text}</p>}
        {features.export_links && canShare && growth && <ShareLinks batchId={batch.id} />}
      </DialogContent>
    </Dialog>
  );
}

type SharedLink = { id: string; created_at: string; ends_at: string; password: boolean; downloads: number; last_download_at: string | null };

function ShareLinks({ batchId }: { batchId: string }) {
  const [days, setDays] = useState("7");
  const [password, setPassword] = useState("");
  const [made, setMade] = useState("");
  const [error, setError] = useState("");
  const links = useQuery({
    queryKey: ["export-links", batchId],
    queryFn: async () => {
      const { data, error: failure } = await supabase.rpc("list_export_links", { _batch_id: batchId });
      if (failure) throw failure;
      return (data ?? []) as unknown as SharedLink[];
    },
  });
  async function create(event: FormEvent) {
    event.preventDefault();
    setError("");
    const { data, error: failure } = await supabase.rpc("create_export_link", { _batch_id: batchId, _days: Number(days), _password: password || undefined });
    if (failure) return setError(errorMessage(failure, "Could not make the link. Try again."));
    setMade(new URL(`/download/${data}`, verifyOrigin()).href);
    setPassword("");
    void links.refetch();
  }
  async function end(id: string) {
    setError("");
    const { error: failure } = await supabase.rpc("end_export_link", { _id: id });
    if (failure) setError(errorMessage(failure, "Could not end the link. Try again."));
    void links.refetch();
  }
  return (
    <section aria-labelledby="share-heading" className="space-y-3 border-t pt-4 text-sm">
      <div><h3 id="share-heading" className="font-bold">Send a download link</h3><p className="text-muted-foreground">Anyone with the link can download every certificate in this batch, with the names on them, until it ends.</p></div>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => void create(event)}>
        <div className="space-y-1.5"><Label htmlFor="link-days" className="block">Ends in</Label><select id="link-days" value={days} onChange={(event) => setDays(event.target.value)} className="h-11 rounded-lg border bg-card px-3">{[1, 7, 14, 30].map((value) => <option key={value} value={value}>{count(value, "day")}</option>)}</select></div>
        <div className="min-w-40 flex-1 space-y-1.5"><Label htmlFor="link-password">Password (optional)</Label><Input id="link-password" type="text" autoComplete="off" minLength={8} maxLength={72} value={password} onChange={(event) => setPassword(event.target.value)} /></div>
        <Button type="submit" variant="outline">Make a link</Button>
      </form>
      {made && <div role="status" className="space-y-1 rounded-xl border p-3"><p>Copy it now. It is shown only once.</p><p className="flex items-center gap-2"><code className="min-w-0 select-all break-all">{made}</code><Button type="button" size="icon" variant="ghost" aria-label="Copy the link" onClick={() => void copyText("Link", made)}><Copy /></Button></p></div>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <ul className="divide-y">{links.data?.map((link) => {
        const over = new Date(link.ends_at) <= new Date();
        return (
          <li key={link.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>Made {longDate(link.created_at)} · {over ? "ended" : `ends ${longDate(link.ends_at)}`} · {link.password ? "password" : "no password"} · {count(link.downloads, "download")}</span>
            {!over && <Button size="sm" variant="outline" onClick={() => void end(link.id)}>End now</Button>}
          </li>
        );
      })}</ul>
    </section>
  );
}
