import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Download, Link2, Plus, Printer, RefreshCw, ScanLine } from "lucide-react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { EngagementNumbers } from "@/components/BatchActivityDialog";
import { PrintOrderForm } from "@/components/PrintOrderForm";
import { PrintPressExport } from "@/components/PrintPressExport";
import { PrintRosterForm } from "@/components/PrintRosterForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveCertificateFile } from "@/lib/certificate-download";
import {
  createProofSignature, downloadPrintFile, isUuid, loadPrintGeneration, loadPrintOrder, loadPrintOrders,
  printAssetPath, saveRoster, unwrap, uploadPrintFile,
} from "@/lib/print-desk";
import { clearUnneededPrintFiles, eachPressFile, pressFilesCleared, proofSample, reprintPage } from "@/lib/print-files";
import { issuingOrigin, verifyOrigin } from "@/lib/verify-link";
import { checkPrintNames, createPrintZip, printManifest, printSampleRows, renderPrintPdf } from "@/lib/print-renderer";
import { PRINT_BROWSER_BATCH_LIMIT } from "@/lib/print-limits";
import type { PrintGeneration, PrintIssuance, PrintOrderView, PrintProof, PrintStatus } from "@/lib/print-types";
import { resolveWorkspace } from "@/lib/workspace";

const statusLabel: Record<PrintStatus, string> = {
  draft: "Draft", proof_sent: "Proof sent", changes_requested: "Changes requested", approved: "Approved",
  print_ready: "Print ready", printed: "Printed", delivered: "Delivered", closed: "Closed",
};
const nextStatus: Partial<Record<PrintStatus, PrintStatus>> = { print_ready: "printed", printed: "delivered", delivered: "closed" };
const activeGeneration = (status?: PrintGeneration["status"] | null) =>
  status === "queued" || status === "rendering" || status === "uploading";
const generationStatus: Record<PrintGeneration["status"], string> = {
  queued: "PDF queued", rendering: "Rendering PDF", uploading: "Uploading PDF",
  succeeded: "PDF ready", failed: "Generation failed", cancelled: "Generation cancelled",
};
const generationErrors: Record<NonNullable<PrintGeneration["last_error"]>, string> = {
  render: "The worker could not render this PDF. Check the artwork and names before retrying.",
  storage: "The private PDF transfer failed. Retry the job.",
  credits: "Add certificate credits before retrying.",
  interrupted: "The worker was interrupted. Retry once it is running.",
  approval: "The approved proof or workspace access changed.",
};
const PAGE_ROWS = 100;
const selectClass = "min-h-10 rounded-md border border-input bg-background px-3 text-sm";
const moneyLine = (quote: string) => quote || "Invoice offline";

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="workspace-panel space-y-4 p-5 sm:p-6"><h2 className="text-xl font-bold">{title}</h2>{children}</section>;
}

function ShareLink({ path, label }: { path: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const url = new URL(path, window.location.origin).toString();
  return (
    <div className="flex flex-wrap gap-2">
      <Input aria-label={label} value={url} readOnly className="min-w-0 flex-1" onFocus={(event) => event.target.select()} />
      <Button type="button" variant="outline" onClick={() => {
        void navigator.clipboard?.writeText(url).then(() => setCopied(true)).catch(() => setCopied(false));
      }}><Link2 /> {copied ? "Copied" : "Copy link"}</Button>
    </div>
  );
}

function OrderBoard({ organizationId, newOrder }: { organizationId: string; newOrder: boolean }) {
  const orders = useQuery({
    queryKey: ["print-desk", organizationId], queryFn: () => loadPrintOrders(organizationId),
    refetchInterval: (query) => query.state.data?.some((job) => activeGeneration(job.generation_status)) ? 5000 : false,
  });
  const [filter, setFilter] = useState("");
  useEffect(() => {
    // Tidying up can wait for the next visit if it fails.
    if (newOrder) void clearUnneededPrintFiles(organizationId).catch(() => undefined);
  }, [newOrder, organizationId]);
  const rows = orders.data?.filter((row) => !filter || row.status === filter) ?? [];
  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div><h1 className="text-3xl font-extrabold tracking-tight">Print Desk</h1>
          <p className="mt-2 text-sm text-muted-foreground">Event orders, proofs, press files, and reprints.</p></div>
        {newOrder && <Button asChild><Link to={"/print-desk/new?workspace=" + organizationId}><Plus /> New order</Link></Button>}
      </header>
      <Panel title="Job board">
        <div className="flex justify-between gap-3">
          <select aria-label="Filter by status" className={selectClass} value={filter} onChange={(event) => setFilter(event.target.value)}>
            <option value="">All statuses</option>
            {Object.entries(statusLabel).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <Button variant="outline" onClick={() => void orders.refetch()} aria-label="Refresh job board"><RefreshCw /></Button>
        </div>
        {orders.isPending && <p role="status" className="text-sm">Loading orders…</p>}
        {orders.error && <p role="alert" className="text-sm text-destructive">{orders.error.message}</p>}
        {!orders.isPending && !orders.error && !rows.length && <p className="text-sm text-muted-foreground">No orders in this view.</p>}
        <div className="divide-y">
          {rows.map((row) => (
            <Link key={row.id} to={"/print-desk/" + row.id} className="grid gap-2 rounded-md px-2 py-4 hover:bg-muted/50 sm:grid-cols-[1fr_auto]">
              <div><p className="font-bold">{row.event_name}</p><p className="mt-1 text-sm text-muted-foreground">{row.organizer} · Due {row.due_date}</p></div>
              <div className="flex items-center gap-3 text-sm sm:justify-end">
                <span>{row.quantity} certificates</span>
                <span className="rounded-full bg-secondary px-3 py-1 font-medium text-primary">
                  {row.generation_status ? generationStatus[row.generation_status] : statusLabel[row.status]}
                </span>
              </div>
            </Link>
          ))}
        </div>
      </Panel>
    </>
  );
}

function OrderWorkspace({ view, refresh }: { view: PrintOrderView; refresh: () => Promise<unknown> }) {
  const { order, vendor, can_manage: admin, proofs, issued } = view;
  const currentProof = proofs[0];
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [addition, setAddition] = useState({ attendee_id: "", recipient_name: "" });
  const [search, setSearch] = useState("");
  const [reason, setReason] = useState("");
  const [showRoster, setShowRoster] = useState(false);
  const [rosterLimit, setRosterLimit] = useState(PAGE_ROWS);
  const [reprintLimit, setReprintLimit] = useState(PAGE_ROWS);
  const useWorker = view.print_rows.length > PRINT_BROWSER_BATCH_LIMIT;
  const generation = useQuery({
    queryKey: ["print-generation", order.id, currentProof?.id],
    queryFn: () => loadPrintGeneration(order.id),
    enabled: useWorker && order.status === "approved",
    refetchInterval: useWorker && order.status === "approved" ? 5000 : false,
  });
  const job = generation.data?.proof_id === currentProof?.id ? generation.data : null;
  const processing = activeGeneration(job?.status);
  const jobReady = job?.status === "succeeded";
  const jobCancelled = job?.status === "cancelled";
  useEffect(() => {
    if ((jobReady || jobCancelled) && order.status === "approved") void refresh();
  }, [jobReady, jobCancelled, order.status, refresh]);
  const currentCodes = new Set(issued.map((row) => row.verification_token));
  const newRows = order.roster.filter((row) => !currentCodes.has(row.verification_token));
  const mayChange = admin && !["delivered", "closed"].includes(order.status);
  const maySend = admin && ["draft", "changes_requested", "proof_sent"].includes(order.status) && newRows.length > 0;
  const matches = issued.filter((row) =>
    (row.recipient_name + " " + row.attendee_id + " " + row.serial_number).toLowerCase().includes(search.trim().toLowerCase()));

  const run = async (label: string, action: () => Promise<unknown>, reload = true) => {
    if (busy) return;
    setBusy(label);
    setProgress("");
    setError("");
    try {
      await action();
      if (reload) await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Print Desk could not finish this action.");
    } finally {
      setBusy("");
      setProgress("");
    }
  };

  const sample = async () => {
    await checkPrintNames(order, newRows);
    return renderPrintPdf(order, await downloadPrintFile(order.artwork_path),
      printSampleRows(newRows), verifyOrigin(), { proof: true });
  };
  const sendProof = () => run("Preparing proof", async () => {
    const path = printAssetPath(order, "proof", "pdf");
    await uploadPrintFile(path, await sample());
    unwrap(await supabase.rpc("publish_print_proof", {
      _id: order.id, _revision: order.revision, _path: path, _signature: await createProofSignature(path),
    }));
  });
  const release = () => run(useWorker ? "Queueing press PDF" : "Generating press PDF", async () => {
    if (!currentProof || view.print_rows.length > view.balance) throw new Error("Add credits before releasing this proof.");
    const origin = issuingOrigin();
    if (useWorker) {
      unwrap(await supabase.rpc("queue_print_generation", {
        _id: order.id, _revision: order.revision, _proof_id: currentProof.id,
      }));
      await generation.refetch();
      return;
    }
    const path = printAssetPath(order, "press", "pdf");
    const file = await renderPrintPdf(order, await downloadPrintFile(order.artwork_path), view.print_rows,
      origin, { onProgress: (done) => setProgress(done + " / " + view.print_rows.length) });
    await uploadPrintFile(path, file);
    unwrap(await supabase.rpc("release_print_order", {
      _id: order.id, _revision: order.revision, _proof_id: currentProof.id, _path: path,
    }));
  });
  const downloadSample = (proof: PrintProof) => run("Downloading", async () =>
    saveCertificateFile(await proofSample(order, proof), "proof-v" + proof.version + ".pdf"), false);
  const downloadPress = (proof: PrintProof) => run("Downloading", () => eachPressFile(order, proof,
    (done) => setProgress(done + " / " + proof.print_rows.length),
    (file, _rows, range) => saveCertificateFile(file, "press-v" + proof.version + range + ".pdf")), false);
  const reprint = (entry: PrintIssuance) => run("Preparing reprint", async () => {
    const file = await reprintPage(order, entry);
    unwrap(await supabase.rpc("record_print_reprint", {
      _id: order.id, _issuance_id: entry.id, _reason: reason.trim(),
    }));
    saveCertificateFile(file, entry.serial_number + ".pdf");
    setReason("");
  });
  const addAttendee = (event: FormEvent) => {
    event.preventDefault();
    void run("Saving attendee", async () => {
      await saveRoster(order.id, order.revision, [addition], true);
      setAddition({ attendee_id: "", recipient_name: "" });
    });
  };
  const downloadZip = (proof: PrintProof) => run("Building ZIP", () => {
    const showProgress = (done: number) => setProgress(done + " / " + proof.print_rows.length);
    return eachPressFile(order, proof, showProgress, async (press, rows, range) =>
      saveCertificateFile(await createPrintZip(press, rows, showProgress), "print-v" + proof.version + range + ".zip"));
  }, false);

  return (
    <>
      <Link to={"/print-desk?workspace=" + order.organization_id} className="inline-flex items-center gap-2 text-sm font-semibold text-primary"><ArrowLeft className="size-4" /> Job board</Link>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div><h1 className="text-3xl font-extrabold tracking-tight">{order.event_name}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{order.organizer} · {vendor}</p></div>
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-secondary px-3 py-1 text-sm font-semibold text-primary">{statusLabel[order.status]}</span>
          <Button variant="outline" disabled={!!busy} onClick={() => void refresh()}><RefreshCw /> Refresh</Button>
        </div>
      </header>
      {busy && <div role="status" className="sticky top-16 z-20 rounded-lg border bg-card p-3 text-sm font-semibold lg:top-0">{busy}… {progress}</div>}
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
      <Panel title="Order">
        <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
          {[
            ["Attendees", order.roster.length], ["Deadline", order.due_date], ["Paper", (order.paper === "a4" ? "A4" : "Letter") + (order.stock ? " · " + order.stock : "")],
            ["Quote", moneyLine(order.quote)],
          ].map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="mt-1 font-semibold">{value}</dd></div>)}
        </dl>
        {mayChange && !issued.length && <Button variant="outline" disabled={!!busy} onClick={() => setEditing(!editing)}>{editing ? "Close edit" : "Edit event and artwork"}</Button>}
        {nextStatus[order.status] && admin && <Button className="ml-2" disabled={!!busy} onClick={() => {
          void run("Updating status", async () => unwrap(await supabase.rpc("advance_print_order", {
            _id: order.id, _revision: order.revision, _status: nextStatus[order.status]!,
          })));
        }}>Mark {statusLabel[nextStatus[order.status]!].toLowerCase()}</Button>}
      </Panel>
      {editing && <PrintOrderForm key={order.revision} order={order} organizationId={order.organization_id} vendorName={vendor}
        onSaved={() => { setEditing(false); void refresh(); }} onCancel={() => setEditing(false)} />}
      <Panel title="Attendee roster">
        {mayChange && !order.roster.length && order.status === "draft" && (
          <div className="space-y-2"><p className="text-sm text-muted-foreground">Organiser upload link</p>
            <ShareLink path={"/print-upload/" + order.id + "/" + order.upload_token} label="Organiser upload link" /></div>
        )}
        {mayChange && <PrintRosterForm key={order.revision} disabled={!!busy} merge={issued.length > 0} onSave={(attendees) =>
          run("Saving roster", () => saveRoster(order.id, order.revision, attendees, issued.length > 0))} />}
        {mayChange && !!order.roster.length && (
          <form onSubmit={addAttendee} className="flex flex-wrap items-end gap-2 border-t pt-4">
            <label className="space-y-1 text-sm">Attendee ID<Input value={addition.attendee_id} required maxLength={120}
              onChange={(event) => setAddition({ ...addition, attendee_id: event.target.value })} /></label>
            <label className="space-y-1 text-sm">Printed name<Input value={addition.recipient_name} required maxLength={180}
              onChange={(event) => setAddition({ ...addition, recipient_name: event.target.value })} /></label>
            <Button disabled={!!busy} variant="outline">Add or correct name</Button>
          </form>
        )}
        {!!order.roster.length && <Button variant="ghost" onClick={() => setShowRoster(!showRoster)}>{showRoster ? "Hide roster" : "View roster"} ({order.roster.length})</Button>}
        {showRoster && <>
          <div className="max-h-72 overflow-auto rounded-md border">
            <table className="w-full text-left text-sm">
              <thead><tr className="border-b bg-muted"><th className="p-2">ID</th><th className="p-2">Printed name</th></tr></thead>
              <tbody>{order.roster.slice(0, rosterLimit).map((row) => <tr className="border-b last:border-0" key={row.attendee_id}>
                <td className="p-2">{row.attendee_id}</td><td className="break-words p-2">{row.recipient_name}</td>
              </tr>)}</tbody>
            </table>
          </div>
          {order.roster.length > rosterLimit && <Button variant="outline" onClick={() => setRosterLimit(rosterLimit + PAGE_ROWS)}>
            Show more ({rosterLimit} of {order.roster.length})
          </Button>}
        </>}
      </Panel>
      <Panel title="Proof and release">
        {!currentProof && <p className="text-sm text-muted-foreground">Save a roster to prepare the first proof.</p>}
        {currentProof && <p className="text-sm">Latest proof v{currentProof.version} · {currentProof.status.replace(/_/g, " ")}</p>}
        {currentProof?.note && <p className="whitespace-pre-wrap rounded-md bg-muted p-3 text-sm">{currentProof.note}</p>}
        {order.status === "proof_sent" && currentProof && (
          <div className="space-y-2">
            <ShareLink path={"/print-proof/" + currentProof.token} label="Organiser proof link" />
            <p className="text-xs text-muted-foreground">Expires {new Date(currentProof.expires_at).toLocaleString()}</p>
          </div>
        )}
        {maySend && <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={!!busy} onClick={() => void run("Rendering preview", async () =>
            saveCertificateFile(await sample(), "sample-proof.pdf"), false)}>Preview samples</Button>
          <Button disabled={!!busy} onClick={() => void sendProof()}>{order.status === "proof_sent" ? "Replace proof link" : "Create proof link"}</Button>
        </div>}
        {admin && order.status === "approved" && currentProof && (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">{view.print_rows.length} certificates to print. {view.balance} credits available.</p>
            {useWorker && (processing || jobReady) && job ? (
              <div role="status" className="rounded-lg border bg-muted/50 p-3 text-sm">
                <p className="font-semibold">{generationStatus[job.status]} · {job.pages_done} / {job.pages_total} pages</p>
                <p className="text-muted-foreground">You can leave this page while the worker runs.</p>
              </div>
            ) : (
              <Button disabled={!!busy || view.print_rows.length > view.balance} onClick={() => void release()}>
                <Printer /> {job?.status === "failed" ? "Retry background generation" : useWorker ? "Generate in background" : "Release press PDF"}
              </Button>
            )}
            {job?.status === "failed" && job.last_error && <p role="alert" className="text-sm text-destructive">{generationErrors[job.last_error]}</p>}
            {view.print_rows.length > view.balance && <Link className="block text-sm font-semibold text-primary" to="/billing">Add certificate credits</Link>}
          </div>
        )}
        {!!proofs.length && <div className="divide-y">
          {proofs.map((proof) => (
            <div className="flex flex-wrap items-center justify-between gap-2 py-3" key={proof.id}>
              <p className="text-sm font-semibold">Proof v{proof.version} · {proof.status.replace(/_/g, " ")}</p>
              <div className="flex flex-wrap gap-2">
                {(proof.released_at || (proof === currentProof && proof.status !== "superseded")) && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void downloadSample(proof)}>Proof PDF</Button>}
                {proof.press_path && <>
                  <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void downloadPress(proof)}>
                    <Download /> Press PDF
                  </Button>
                  <Button size="sm" variant="outline" disabled={!!busy} onClick={() =>
                    saveCertificateFile(new Blob([printManifest(proof.print_rows)], { type: "text/csv;charset=utf-8" }), "manifest-v" + proof.version + ".csv")}>Manifest</Button>
                  <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void downloadZip(proof)}>Individual PDFs ZIP</Button>
                </>}
              </div>
              {proof.press_path && <PrintPressExport order={order} proof={proof} canManage={admin && !pressFilesCleared(order)} />}
            </div>
          ))}
        </div>}
      </Panel>
      {!!issued.length && <Panel title="Scans"><EngagementNumbers kind="print_order" id={order.id} /></Panel>}
      {!!issued.length && <Panel title="Reprints">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input type="search" aria-label="Find certificate" placeholder="Find by name, ID or serial" value={search}
            onChange={(event) => { setSearch(event.target.value); setReprintLimit(PAGE_ROWS); }} />
          {admin && <Input aria-label="Reprint reason" placeholder="Reprint reason" maxLength={240} value={reason} onChange={(event) => setReason(event.target.value)} />}
        </div>
        <div className="max-h-96 divide-y overflow-auto">
          {matches.slice(0, reprintLimit).map((entry) => (
            <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold">{entry.recipient_name} · {entry.attendee_id}</p>
                <p className="break-all text-xs text-muted-foreground">{entry.serial_number} · {entry.reprints} reprints</p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" asChild><Link to={"/verify/" + entry.verification_token}><ScanLine /> Verify</Link></Button>
                {admin && <Button size="sm" variant="outline" disabled={!!busy || !reason.trim()} onClick={() => void reprint(entry)}>Reprint</Button>}
              </div>
            </div>
          ))}
          {!matches.length && <p className="py-3 text-sm text-muted-foreground">No matching certificates.</p>}
        </div>
        {matches.length > reprintLimit && <Button variant="outline" onClick={() => setReprintLimit(reprintLimit + PAGE_ROWS)}>
          Show more ({reprintLimit} of {matches.length})
        </Button>}
      </Panel>}
    </>
  );
}

export default function PrintDesk() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const workspaces = useQuery({
    queryKey: ["print-workspaces", user?.id],
    queryFn: async () => {
      const visible = unwrap(await supabase.from("organizations").select("id, name").order("created_at"));
      return visible.length ? visible : [await resolveWorkspace(user!.id)];
    },
    enabled: !!user && (!id || id === "new"),
  });
  const workspace = workspaces.data?.find((option) => option.id === params.get("workspace")) ?? workspaces.data?.[0];
  const admin = useQuery({
    queryKey: ["print-admin", user?.id, workspace?.id],
    queryFn: async () => unwrap(await supabase.rpc("is_org_admin", { _user_id: user!.id, _org_id: workspace!.id })),
    enabled: !!user && !!workspace && (!id || id === "new"),
  });
  const order = useQuery({
    queryKey: ["print-order", id], queryFn: () => loadPrintOrder(id!), enabled: isUuid(id),
    refetchInterval: (query) => query.state.data?.order.status === "proof_sent" ? 15000 : false,
  });
  const detail = !!id && id !== "new";
  const invalid = detail && !isUuid(id);
  const loading = detail ? order.isPending : workspaces.isPending || admin.isLoading;
  const error = detail ? order.error : workspaces.error ?? admin.error;
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-8 lg:py-10">
      {invalid ? <p role="alert">Print order unavailable.</p> : error ? <p role="alert" className="text-destructive">{error.message}</p>
        : loading ? <p role="status">Loading Print Desk…</p>
          : detail && order.data ? <OrderWorkspace key={id} view={order.data} refresh={order.refetch} />
            : id === "new" && workspace && admin.data ? <>
              <h1 className="text-3xl font-extrabold">New print order</h1>
              <PrintOrderForm key={workspace.id} organizationId={workspace.id} vendorName={workspace.name}
                onSaved={(orderId) => navigate("/print-desk/" + orderId)}
                onCancel={() => navigate("/print-desk?workspace=" + workspace.id)} />
            </> : workspace ? <>
              {id === "new" && <p role="alert" className="text-sm text-destructive">A workspace admin must create print orders.</p>}
              {(workspaces.data?.length ?? 0) > 1 && <label className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                Workspace <select className={selectClass} value={workspace.id} onChange={(event) => setParams({ workspace: event.target.value })}>
                  {workspaces.data?.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                </select>
              </label>}
              <OrderBoard key={workspace.id} organizationId={workspace.id} newOrder={!!admin.data} />
            </> : null}
    </div>
  );
}

