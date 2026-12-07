import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle, FileCheck2, FileUp } from "lucide-react";
import { Helmet } from "react-helmet-async";
import { useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PrintRosterForm } from "@/components/PrintRosterForm";
import { supabase } from "@/integrations/supabase/client";
import { isUuid, loadOrganizerProof, loadOrganizerUpload, proofSampleUrl, saveRoster, unwrap } from "@/lib/print-desk";

function OrganizerLayout({ vendor, logo, icon, children }: { vendor?: string; logo?: string | null; icon: ReactNode; children: ReactNode }) {
  return (
    <main className="min-h-screen bg-muted/40 px-4 py-8 sm:py-14">
      <Helmet>
        <title>{vendor ? vendor + " · Event print desk" : "Event print desk"}</title>
        <meta name="robots" content="noindex, nofollow" />
        <meta name="referrer" content="no-referrer" />
      </Helmet>
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-lg bg-secondary text-primary">
            {logo ? <img src={logo} alt="" referrerPolicy="no-referrer" className="h-9 w-9 rounded object-contain" /> : icon}
          </div>
          {vendor && <span className="font-bold">{vendor}</span>}
        </div>
        <section className="workspace-panel space-y-5 p-5 sm:p-8">{children}</section>
      </div>
    </main>
  );
}

export function PrintProofPage() {
  const { token } = useParams();
  const query = useQuery({
    queryKey: ["organizer-print-proof", token],
    enabled: isUuid(token),
    queryFn: () => loadOrganizerProof(token!),
    retry: false,
  });
  const [note, setNote] = useState("");
  const [search, setSearch] = useState("");
  const [visibleRows, setVisibleRows] = useState(100);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const proof = query.data;
  const rows = proof?.roster.filter(({ recipient_name, serial_number }) =>
    (recipient_name + " " + serial_number).toLowerCase().includes(search.trim().toLowerCase())) ?? [];
  const respond = async (approved: boolean) => {
    if (!token || busy) return;
    setBusy(true);
    setError("");
    try {
      unwrap(await supabase.rpc("respond_print_proof", { _token: token, _approved: approved, _note: note.trim() }));
      await query.refetch();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save your response.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <OrganizerLayout vendor={proof?.vendor} logo={proof?.logo} icon={<FileCheck2 />}>
      {!isUuid(token) || !query.isPending && !proof ? <div>
        <h1 className="text-2xl font-bold">Proof unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">Ask your printer for a current proof link.</p>
        {query.error && <Button type="button" variant="outline" className="mt-3" onClick={() => void query.refetch()}>Retry</Button>}
      </div> : !proof ? <p role="status">Loading proof…</p> : <>
        <header>
          <p className="text-sm text-muted-foreground">Proof v{proof.version} · {proof.organizer}</p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight">{proof.event_name}</h1>
          <p className="mt-2 text-sm">{proof.title}</p>
        </header>
        <Button asChild variant="outline"><a href={proofSampleUrl(proof)} target="_blank" rel="noreferrer">Open sample PDF</a></Button>
        {proof.status === "sent" ? <p className="text-sm text-muted-foreground">Check the artwork and every printed name before approving.</p>
          : <div role="status" className="flex items-center gap-2 rounded-lg border bg-muted/50 p-3 text-sm font-semibold">
            <CheckCircle className="size-4" /> {proof.status === "approved" ? "Proof approved" : "Changes requested"}
          </div>}
        <div className="space-y-2">
          <Label htmlFor="proof-roster-search">Names and serials ({proof.roster.length})</Label>
          <Input id="proof-roster-search" type="search" placeholder="Find a name or serial" value={search}
            onChange={(event) => { setSearch(event.target.value); setVisibleRows(100); }} />
          <ul className="max-h-72 divide-y overflow-y-auto rounded-md border px-3">
            {rows.slice(0, visibleRows).map((row) => <li key={row.serial_number} className="py-2 text-sm">
              <p className="break-words font-semibold">{row.recipient_name}</p>
              <p className="break-all text-xs text-muted-foreground">{row.serial_number}</p>
            </li>)}
            {!rows.length && <li className="py-2 text-sm text-muted-foreground">No matching names.</li>}
          </ul>
          {rows.length > visibleRows && <Button type="button" variant="outline" onClick={() => setVisibleRows(visibleRows + 100)}>
            Show more ({visibleRows} of {rows.length})
          </Button>}
        </div>
        {proof.status === "sent" ? <div className="space-y-3 border-t pt-5">
          <Label htmlFor="proof-note">Note to printer</Label>
          <Textarea id="proof-note" value={note} maxLength={1000} disabled={busy}
            onChange={(event) => setNote(event.target.value)} placeholder="List any changes needed" />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="grid gap-2 sm:flex">
            <Button disabled={busy} onClick={() => void respond(true)}>Approve proof v{proof.version}</Button>
            <Button variant="outline" disabled={busy || !note.trim()} onClick={() => void respond(false)}>Request changes</Button>
          </div>
        </div> : proof.note && <p className="whitespace-pre-wrap text-sm">{proof.note}</p>}
      </>}
    </OrganizerLayout>
  );
}

export function PrintUploadPage() {
  const { id, token } = useParams();
  const valid = isUuid(id) && isUuid(token);
  const query = useQuery({
    queryKey: ["organizer-print-upload", id, token],
    enabled: valid,
    queryFn: () => loadOrganizerUpload(id!, token!),
    retry: false,
  });
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const job = query.data;
  return (
    <OrganizerLayout vendor={job?.vendor} icon={<FileUp />}>
      <h1 className="text-2xl font-bold">{saved ? "Roster received" : job ? "Upload attendee roster" : "Roster upload"}</h1>
      {saved ? <p role="status" className="text-sm text-muted-foreground">Your printer can now prepare the proof.</p>
        : valid && query.isPending ? <p role="status">Loading order…</p>
          : !job ? <p className="text-sm text-muted-foreground">Ask your printer for a current upload link.</p>
            : <>
              <p className="text-sm text-muted-foreground">{job.event_name}. Include an attendee ID and printed name for every row.</p>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <PrintRosterForm disabled={busy} merge={false} onSave={async (rows) => {
                if (busy) return;
                setBusy(true);
                setError("");
                try {
                  await saveRoster(id!, job.revision, rows, false, token!);
                  setSaved(true);
                } catch (cause) {
                  setError(cause instanceof Error ? cause.message : "Could not send the roster.");
                } finally {
                  setBusy(false);
                }
              }} />
            </>}
    </OrganizerLayout>
  );
}

