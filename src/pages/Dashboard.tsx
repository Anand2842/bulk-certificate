import { lazy, Suspense, useState, useEffect, useCallback, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { Activity, ArrowRight, ArrowUpRight, Coins, Download, Eye, FileBadge, FolderArchive, Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { useFeatures } from "@/lib/features";
import { errorMessage } from "@/lib/utils";
import { ExportDialog } from "@/components/ExportDialog";
import { ExportRecordsButton } from "@/components/ExportRecordsButton";
import { certificateRecordColumns, saveCertificatePdf, type CertificateRecord } from "@/lib/certificate-pdf-source";
import { DesignGallery, DesignLibrary, SavedDesignArtwork } from "@/components/DesignGallery";
import { certificateDesigns, pendingDesignPrefix, type SavedDesign } from "@/lib/certificate-designs";
import type { Tables } from "@/integrations/supabase/types";
import { resolveWorkspace } from "@/lib/workspace";
import { BatchActivityDialog } from "@/components/BatchActivityDialog";
import { EndingCertificates } from "@/components/EndingCertificates";
import { GrowthNote } from "@/components/GrowthNote";
import { UsageMeter, useCertificateUsage } from "@/components/UsageMeter";
import { count, hasGrowthPlan, usagePrompt } from "@/lib/usage";
import { CertificateLifecycleDialog, type ManagedCertificate } from "@/components/CertificateLifecycleDialog";
import { CertificateShareKitDialog, type ShareableCertificate } from "@/components/CertificateShareKitDialog";
import { RecipientReports } from "@/components/RecipientReports";
const CertificateReport = lazy(() => import("@/components/CertificateReport"));
const ScanOffers = lazy(() => import("@/components/ScanOffers"));
const Enquiries = lazy(() => import("@/components/Enquiries"));
const EmailSettings = lazy(() => import("@/components/EmailSettings"));
const Connections = lazy(() => import("@/components/Connections"));
const viewTitles: Record<string, string> = { templates: "Templates", certificates: "Certificates", batches: "Batches", reports: "Reports", offers: "Offers", enquiries: "Enquiries", emails: "Emails", connections: "Connections" };
const recordsPerPage = 25;
const uuidPattern = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const certificateColumns = `id, organization_id, status, issued_at, recipient_email, recipient_phone, ${certificateRecordColumns}` as const;
type CertificateSummary = ManagedCertificate & CertificateRecord & Pick<Tables<"certificates">, "status" | "issued_at">;
const batchColumns = "id, name, status, total_count, generated_count, failed_count, last_error, created_at";
type BatchSummary = Pick<Tables<"certificate_batches">,
  "id" | "name" | "status" | "total_count" | "generated_count" | "failed_count" | "last_error" | "created_at">;
const batchErrors: Record<string, string> = {
  render: "PDF rendering failed",
  storage: "PDF storage failed",
  credits: "Certificate credits ran out",
  interrupted: "Worker interrupted",
  validation: "Recipient validation failed",
};
const substringPattern = (value: string) => `%${value.trim().replace(/[\\%_*]/g, "\\$&")}%`;

const Dashboard = () => {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const view = params.get("view") ?? "overview";
  const requestedReference = params.get("ref");
  const recordReference = requestedReference && uuidPattern.test(requestedReference) ? requestedReference : null;
  const isOverview = !(view in viewTitles);
  const features = useFeatures();
  const requestedDesign = certificateDesigns.find((design) => design.id === params.get("design"));
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [stats, setStats] = useState({ templates: 0, certificates: 0, verifications: 0, issuerClicks: 0, batches: 0 });
  const [certificates, setCertificates] = useState<CertificateSummary[]>([]);
  const [managedCertificate, setManagedCertificate] = useState<ManagedCertificate | null>(null);
  const [sharedCertificate, setSharedCertificate] = useState<ShareableCertificate | null>(null);
  const shareTrigger = useRef<HTMLButtonElement | null>(null);
  const [templates, setTemplates] = useState<SavedDesign[]>([]);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [orgName, setOrgName] = useState("");
  const { data: usage, refetch: refetchUsage } = useCertificateUsage(orgId);
  // Each prompt (80% and 100%) shows until it is hidden once, then not again until the next year.
  const prompt = usage && usagePrompt(usage);
  const promptKey = prompt && `allowance-prompt:${orgId}:${prompt.level}:${usage.resets_at}`;
  const [hiddenPrompt, setHiddenPrompt] = useState<string | null>(null);
  const showPrompt = promptKey && hiddenPrompt !== promptKey && !localStorage.getItem(promptKey);
  const [openBatch, setOpenBatch] = useState<{ id: string; name: string } | null>(null);
  const [exportBatch, setExportBatch] = useState<{ id: string; name: string; generated_count: number } | null>(null);

  // Search
  const [certSearch, setCertSearch] = useState("");
  const [batchSearch, setBatchSearch] = useState("");
  const [certPage, setCertPage] = useState(0);
  const [batchPage, setBatchPage] = useState(0);
  const [templateSearch, setTemplateSearch] = useState("");

  // Delete batch dialog
  const [deleteBatchId, setDeleteBatchId] = useState<string | null>(null);
  const [deleteBatchName, setDeleteBatchName] = useState("");
  const [deleting, setDeleting] = useState(false);

  // Delete template dialog
  const [deleteTemplateId, setDeleteTemplateId] = useState<string | null>(null);
  const [deleteTemplateName, setDeleteTemplateName] = useState("");
  const [deletingTemplate, setDeletingTemplate] = useState(false);

  // Rename template
  const [renameTemplateId, setRenameTemplateId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renaming, setRenaming] = useState(false);

  const loadData = useCallback(async () => {
    if (!user) return;

    const { id: oid, name } = await resolveWorkspace(user.id);
    setOrgId(oid);
    setOrgName(name);

    // Run stat counts independently so one failure doesn't blank the whole overview.
    // Verifications are counted via an embedded FK filter — a single tiny request,
    // instead of fetching every certificate id and stuffing them into .in(...) which
    // produces a URL too large for the edge proxy and hangs forever as (pending).
    const settle = async <T,>(p: PromiseLike<T>, label: string): Promise<T | null> => {
      try { return await p; } catch (e) { console.error(`[dashboard] ${label} failed`, e); return null; }
    };


    const countVerificationEvents = (event: string) => supabase
      .from("certificate_verifications")
      .select("id, certificate:certificates!inner(organization_id)", { count: "exact", head: true })
      .eq("certificate.organization_id", oid)
      .eq("event_type", event);

    const [tempRes, certRes, batchRes, verifRes, clickRes] = await Promise.all([
      settle(
        supabase.from("templates").select("id", { count: "exact", head: true }).eq("organization_id", oid),
        "templates count"
      ),
      settle(
        supabase.from("certificates").select("id", { count: "exact", head: true }).eq("organization_id", oid).neq("status", "draft"),
        "certificates count"
      ),
      settle(
        supabase.from("certificate_batches").select("id", { count: "exact", head: true }).eq("organization_id", oid),
        "batches count"
      ),
      settle(countVerificationEvents("verification"), "verifications count"),
      settle(countVerificationEvents("issuer_cta_click"), "issuer link clicks count"),
    ]);

    setStats({
      templates: tempRes?.count || 0,
      certificates: certRes?.count || 0,
      batches: batchRes?.count || 0,
      verifications: verifRes?.count || 0,
      issuerClicks: clickRes?.count || 0,
    });

    const [certsRes, tmplRes] = await Promise.all([
      settle(
        supabase
          .from("certificates")
          .select(certificateColumns)
          .eq("organization_id", oid)
          .neq("status", "draft")
          .order("created_at", { ascending: false })
          .limit(5),
        "certificates list"
      ),
      settle(
        supabase
          .from("templates")
          .select("id, name, created_at, background_url, width_px, height_px")
          .eq("organization_id", oid)
          .order("created_at", { ascending: false }),
        "templates list"
      ),
    ]);

    if (certsRes?.data) setCertificates(certsRes.data);
    if (tmplRes?.data) setTemplates(tmplRes.data.filter((template) => !template.name.startsWith(pendingDesignPrefix)));
  }, [user]);

  const refreshWorkspace = useCallback(() => {
    setLoading(true);
    setLoadError(false);
    void loadData().catch(() => setLoadError(true)).finally(() => setLoading(false));
  }, [loadData]);

  useEffect(() => {
    if (user && !requestedDesign) refreshWorkspace();
  }, [user, requestedDesign, refreshWorkspace]);


  const certResults = useQuery({
    queryKey: ["workspace-certificates", orgId, recordReference, certSearch.trim(), certPage],
    enabled: Boolean(orgId && view === "certificates"),
    queryFn: async ({ signal }) => {
      let query = supabase.from("certificates").select(certificateColumns, { count: "exact" })
        .eq("organization_id", orgId!).neq("status", "draft");
      if (recordReference) {
        query = query.eq("id", recordReference);
      } else if (certSearch.trim()) {
        const pattern = substringPattern(certSearch).replace(/[\\"]/g, "\\$&");
        query = query.or(`recipient_name.ilike."${pattern}",serial_number.ilike."${pattern}"`);
      }
      const first = recordReference ? 0 : certPage * recordsPerPage;
      const { data, count, error } = await query.order("created_at", { ascending: false }).order("id")
        .range(first, first + recordsPerPage - 1).abortSignal(signal);
      if (error) throw error;
      return { records: data, total: count ?? 0 };
    },
  });

  const batchResults = useQuery<{ records: BatchSummary[]; total: number }>({
    queryKey: ["workspace-batches", orgId, recordReference, batchSearch.trim(), batchPage],
    enabled: Boolean(orgId && view === "batches"),
    refetchInterval: (query) => query.state.data?.records.some((batch) =>
      batch.status === "pending" || batch.status === "processing") ? 2500 : false,
    queryFn: async ({ signal }) => {
      let query = supabase.from("certificate_batches").select(batchColumns, { count: "exact" })
        .eq("organization_id", orgId!);
      if (recordReference) query = query.eq("id", recordReference);
      else if (batchSearch.trim()) query = query.ilike("name", substringPattern(batchSearch));
      const first = recordReference ? 0 : batchPage * recordsPerPage;
      const { data, count, error } = await query.order("created_at", { ascending: false }).order("id")
        .range(first, first + recordsPerPage - 1).abortSignal(signal);
      if (error) throw error;
      return { records: data, total: count ?? 0 };
    },
  });

  const filteredCerts = certResults.data?.records ?? [];
  const { refetch: refetchCertificates } = certResults;
  const { data: canManageCertificates } = useQuery({
    queryKey: ["certificate-lifecycle-admin", orgId, user?.id],
    enabled: Boolean(orgId && user && view !== "templates"),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("is_org_admin", { _org_id: orgId!, _user_id: user!.id });
      if (error) throw error;
      return data;
    },
  });
  const refreshLifecycle = useCallback(() => {
    if (view === "certificates") void refetchCertificates();
    else void loadData();
    void refetchUsage();
  }, [view, refetchCertificates, loadData, refetchUsage]);
  const filteredBatches = batchResults.data?.records ?? [];
  const clearRecordReference = () => {
    setCertPage(0);
    setBatchPage(0);
    setParams({ view });
  };
  const filteredTemplates = templateSearch
    ? templates.filter((t) => t.name.toLowerCase().includes(templateSearch.toLowerCase()))
    : templates;

  // Delete a batch that issued nothing. The database refuses any other.
  const handleDeleteBatch = async () => {
    if (!deleteBatchId) return;
    setDeleting(true);
    try {
      // Delete its unissued drafts first
      const { error: certErr } = await supabase
        .from("certificates")
        .delete()
        .eq("batch_id", deleteBatchId);
      if (certErr) throw certErr;

      const { data: deleted, error: batchErr } = await supabase
        .from("certificate_batches")
        .delete()
        .eq("id", deleteBatchId)
        .select("id");
      if (batchErr) throw batchErr;
      // Without the right to delete, the database removes nothing and reports no error.
      if (!deleted.length) throw new Error("Only a workspace admin can delete a batch. Nothing was deleted.");

      toast({ title: "Batch deleted", description: `"${deleteBatchName}" has been removed.` });
      setBatchPage(0);
      setCertPage(0);
      await Promise.all([batchResults.refetch(), certResults.refetch()]);
      await loadData();
    } catch (err: unknown) {
      toast({ title: "Delete failed", description: errorMessage(err, "Try again in a moment."), variant: "destructive" });
    } finally {
      setDeleting(false);
      setDeleteBatchId(null);
    }
  };

  // Delete template
  const handleDeleteTemplate = async () => {
    if (!deleteTemplateId) return;
    setDeletingTemplate(true);
    try {
      const { error } = await supabase.from("templates").delete().eq("id", deleteTemplateId);
      if (error?.code === "23503") {
        throw new Error("Certificates have been issued with this template, so it must be kept.");
      }
      if (error) throw error;
      toast({ title: "Template deleted", description: `"${deleteTemplateName}" has been removed.` });
      await loadData();
    } catch (err: unknown) {
      toast({ title: "Delete failed", description: errorMessage(err, "Try again in a moment."), variant: "destructive" });
    } finally {
      setDeletingTemplate(false);
      setDeleteTemplateId(null);
    }
  };

  // Rename template
  const handleRenameTemplate = async () => {
    if (!renameTemplateId || !renameValue.trim()) return;
    setRenaming(true);
    try {
      const { error } = await supabase.from("templates").update({ name: renameValue.trim() }).eq("id", renameTemplateId);
      if (error) throw error;
      toast({ title: "Template renamed" });
      await loadData();
    } catch (err: unknown) {
      toast({ title: "Rename failed", description: errorMessage(err, "Try again in a moment."), variant: "destructive" });
    } finally {
      setRenaming(false);
      setRenameTemplateId(null);
    }
  };

  if (requestedDesign) return <Navigate to={`/generate?design=${requestedDesign.id}`} replace />;

  const title = viewTitles[view] ?? "Your workspace";

  const renderCertificates = (records: typeof certificates, empty: string) => (
    <div className="divide-y">
      {records.length === 0 && <p className="p-6 text-sm text-muted-foreground">{empty}</p>}
      {records.map((cert) => (
        <div key={cert.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-secondary text-primary"><FileBadge className="size-5" /></span>
            <div className="min-w-0">
              <p className="break-words font-semibold">{cert.recipient_name}</p>
              <p className="break-all text-xs text-muted-foreground">{cert.serial_number} · {new Date(cert.issued_at).toLocaleDateString("en-GB")}</p>
            </div>
          </div>
          <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-1">
            <span className="mr-2 rounded-full bg-muted px-2.5 py-1 text-xs font-medium first-letter:uppercase">{cert.status}</span>
            {(cert.pdf_url || cert.batch_id) && <Button variant="outline" size="sm" onClick={async () => {
              try {
                await saveCertificatePdf(cert);
              } catch {
                toast({ title: "Download failed", description: "Try again in a moment.", variant: "destructive" });
              }
            }} aria-label={`Download PDF for ${cert.recipient_name}`}><Download /> PDF</Button>}
            {cert.status === "active" && (
              <Button variant="outline" size="sm" aria-label={`Share certificate ${cert.serial_number}`} onClick={(event) => {
                shareTrigger.current = event.currentTarget;
                setSharedCertificate({ id: cert.id, organization_id: cert.organization_id });
              }}>Share</Button>
            )}
            {canManageCertificates && <Button variant="outline" size="sm" onClick={() => setManagedCertificate(cert)}
              aria-label={`Manage certificate for ${cert.recipient_name}`}>Manage</Button>}
            <Button variant="ghost" size="icon" asChild><Link to={`/verify/${cert.verification_token}`} aria-label={`Verify certificate for ${cert.recipient_name}`}><Eye /></Link></Button>
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="mx-auto max-w-[85rem] space-y-7 px-4 py-7 sm:px-7 sm:py-9 lg:px-9 xl:px-12">
      {managedCertificate && <CertificateLifecycleDialog key={managedCertificate.id} certificate={managedCertificate}
        onClose={() => setManagedCertificate(null)} onChanged={refreshLifecycle} />}
      {sharedCertificate && <CertificateShareKitDialog key={sharedCertificate.id} certificate={sharedCertificate}
        onClose={() => setSharedCertificate(null)} trigger={shareTrigger.current} />}
      {openBatch && <BatchActivityDialog key={openBatch.id} batch={openBatch} canSend={Boolean(canManageCertificates)} onClose={() => setOpenBatch(null)} />}
      {orgId && exportBatch && <ExportDialog key={exportBatch.id} organizationId={orgId} batch={exportBatch} growth={Boolean(usage && hasGrowthPlan(usage))} canShare={Boolean(canManageCertificates)} onClose={() => setExportBatch(null)} />}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">{title}</h1>
        <Button variant="outline" asChild><Link to="/billing"><Coins /> {usage ? `${count(usage.available)} left` : "Credits"}</Link></Button>
      </header>

      {loadError && (
        <div role="alert" className="workspace-panel flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <span>Could not load your workspace.</span><Button variant="outline" onClick={refreshWorkspace}>Try again</Button>
        </div>
      )}

      {isOverview && (
        <>
          {usage && (usage.state !== "open" || showPrompt) && (
            <section aria-label="Your allowance" className="workspace-panel p-4 sm:p-5">
              <UsageMeter usage={usage} onDismiss={() => { if (promptKey) { localStorage.setItem(promptKey, "hidden"); setHiddenPrompt(promptKey); } }} />
            </section>
          )}
          {orgId && canManageCertificates && <RecipientReports organizationId={orgId} onManage={setManagedCertificate} />}
          <section className="relative isolate overflow-hidden rounded-[32px] bg-brand-ink px-5 py-8 text-brand-paper sm:px-9 sm:py-11">
            <h2 className="max-w-[20ch] text-3xl font-semibold leading-[1.05] tracking-[-0.015em] sm:text-5xl">Make your next certificate</h2>
            <p className="mt-3 max-w-[38ch] text-sm text-brand-stone sm:text-base">Choose a design and issue one certificate or a whole batch.</p>
            <Button asChild className="mt-5"><Link to="/generate">Create certificate <ArrowRight /></Link></Button>
          </section>
          <section aria-labelledby="workspace-designs">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 id="workspace-designs" className="text-xl font-extrabold sm:text-2xl">Start with a design</h2>
              <Button variant="ghost" size="sm" asChild><Link to="/dashboard?view=templates">All templates <ArrowUpRight /></Link></Button>
            </div>
            <DesignGallery />
          </section>
          <section aria-labelledby="recent-certificates">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 id="recent-certificates" className="text-xl font-extrabold sm:text-2xl">Recent certificates</h2>
              <Button variant="ghost" size="sm" asChild><Link to="/dashboard?view=certificates">View all <ArrowUpRight /></Link></Button>
            </div>
            <div className="workspace-panel">{loading ? <p role="status" className="p-6 text-sm text-muted-foreground">Loading certificates…</p> : renderCertificates(certificates.slice(0, 5), "Issued certificates will appear here.")}</div>
          </section>
          {!loading && !loadError && (
            <dl aria-label="Workspace activity" className="workspace-panel grid grid-cols-2 gap-4 p-4 text-sm sm:grid-cols-4 sm:p-5">
              {[
                { label: "Saved templates", value: stats.templates },
                { label: "Certificates issued", value: stats.certificates },
                { label: "Batches", value: stats.batches },
                { label: "Verification scans", value: stats.verifications },
                ...(hasGrowthPlan(usage) ? [{ label: "Issuer link clicks", value: stats.issuerClicks }] : []),
              ].map(({ label, value }) => (
                <div key={label}>
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="text-xl font-extrabold">{value.toLocaleString("en-IN")}</dd>
                </div>
              ))}
            </dl>
          )}
          {orgId && canManageCertificates && usage && (hasGrowthPlan(usage)
            ? <Button variant="outline" asChild><Link to="/dashboard?view=reports">Open reports <ArrowRight /></Link></Button> : <GrowthNote />)}
        </>
      )}

      {view === "templates" && (
        <>
          <section aria-labelledby="saved-designs">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 id="saved-designs" className="text-xl font-extrabold">Saved templates</h2>
              <Button asChild><Link to="/templates/new"><Plus /> New template</Link></Button>
            </div>
            <SearchBox label="Search saved templates" value={templateSearch} onChange={setTemplateSearch} />
            {loading && <p role="status" className="mt-4 text-sm text-muted-foreground">Loading templates…</p>}
            {!loading && !filteredTemplates.length && <p className="workspace-panel mt-4 p-6 text-sm text-muted-foreground">{templateSearch ? "No matching templates." : "Your saved templates will appear here."}</p>}
            <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {filteredTemplates.map((template) => (
                <article key={template.id} className="workspace-panel overflow-hidden">
                  <Link to={`/generate?template=${template.id}`} aria-label={`Use ${template.name}`} className="block bg-muted p-4 focus-visible:outline-offset-[-3px]">
                    <SavedDesignArtwork design={template} />
                  </Link>
                  <div className="space-y-3 p-4">
                    <h3 className="break-words font-bold">{template.name}</h3>
                    <div className="flex flex-wrap gap-1">
                      <Button variant="outline" size="sm" asChild><Link to={`/generate?template=${template.id}`}>Use design</Link></Button>
                      <Button variant="ghost" size="sm" asChild><Link to={`/templates/${template.id}/edit`} aria-label={`Edit ${template.name}`}><Pencil /> Edit</Link></Button>
                      <Button variant="ghost" size="sm" onClick={() => { setRenameTemplateId(template.id); setRenameValue(template.name); }}>Rename</Button>
                      <Button variant="ghost" size="icon" aria-label={`Delete ${template.name}`} onClick={() => { setDeleteTemplateId(template.id); setDeleteTemplateName(template.name); }}><Trash2 /></Button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
          <section aria-labelledby="built-in-designs">
            <h2 id="built-in-designs" className="mb-4 text-xl font-extrabold">Built-in designs</h2>
            <DesignLibrary />
          </section>
        </>
      )}

      {view === "certificates" && (
        <section aria-label="Issued certificates" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {recordReference ? <Button variant="outline" onClick={clearRecordReference}>Show all certificates</Button>
              : <SearchBox label="Search certificates" value={certSearch} onChange={(value) => { setCertSearch(value); setCertPage(0); }} />}
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-muted-foreground">{certResults.data?.total ?? stats.certificates} issued</p>
              {orgId && stats.certificates > 0 && <ExportRecordsButton organizationId={orgId} />}
            </div>
          </div>
          {orgId && canManageCertificates && features.end_date_reminders && (params.has("ending")
            ? <EndingCertificates organizationId={orgId} onChanged={() => void certResults.refetch()} />
            : <Button variant="outline" asChild><Link to="/dashboard?view=certificates&ending=1">Validity ending soon</Link></Button>)}
          <div className="workspace-panel">
            {certResults.isError ? <ListError name="certificates" retry={() => void certResults.refetch()} />
              : certResults.isPending && !loadError ? <p role="status" className="p-6 text-sm text-muted-foreground">Loading certificates…</p>
              : renderCertificates(filteredCerts, recordReference ? "Certificate unavailable."
                : certSearch ? "No matching certificates." : "Issued certificates will appear here.")}
          </div>
          {!recordReference && <Pagination page={certPage} total={certResults.data?.total} onChange={setCertPage} />}
        </section>
      )}

      {view === "batches" && (
        <section aria-label="Certificate batches" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {recordReference ? <Button variant="outline" onClick={clearRecordReference}>Show all batches</Button>
              : <SearchBox label="Search batches" value={batchSearch} onChange={(value) => { setBatchSearch(value); setBatchPage(0); }} />}
            <p className="text-sm text-muted-foreground">{batchResults.data?.total ?? stats.batches} total</p>
          </div>
          <div className="workspace-panel divide-y">
                        {batchResults.isError && <ListError name="batches" retry={() => void batchResults.refetch()} />}
            {batchResults.isPending && !loadError && <p role="status" className="p-6 text-sm text-muted-foreground">Loading batches…</p>}
            {batchResults.isSuccess && filteredBatches.length === 0 && <p className="p-6 text-sm text-muted-foreground">
              {recordReference ? "Batch unavailable." : batchSearch ? "No matching batches." : "Issued batches will appear here."}
            </p>}
            {filteredBatches.map((batch) => (
              <div key={batch.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-secondary text-primary"><FolderArchive className="size-5" /></span>
                  <div className="min-w-0">
                    <p className="break-words font-semibold">{batch.name}</p>
                    <p className="text-xs text-muted-foreground">{batch.generated_count} of {batch.total_count} issued · {new Date(batch.created_at).toLocaleDateString("en-GB")}</p>
                    {batch.failed_count > 0 && (batch.status === "failed" || batch.status === "completed") && (
                      <p className="text-xs text-destructive">
                        {batch.failed_count} failed{batch.last_error && batchErrors[batch.last_error] ? ` · ${batchErrors[batch.last_error]}` : ""}
                      </p>
                    )}
                  </div>
                </div>
                <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
                  <span className="mr-2 rounded-full bg-muted px-2.5 py-1 text-xs font-medium capitalize">{batch.status}</span>
                  <Button variant="outline" size="sm" aria-label={`Activity for ${batch.name}`} onClick={() => setOpenBatch(batch)}><Activity /> Activity</Button>
                  {batch.generated_count > 0 && <Button variant="outline" size="sm" aria-label={`Export ${batch.name}`} onClick={() => setExportBatch(batch)}><Download /> Export</Button>}
                  {batch.generated_count === 0 && <Button variant="ghost" size="icon" aria-label={`Delete ${batch.name}`} onClick={() => { setDeleteBatchId(batch.id); setDeleteBatchName(batch.name); }}><Trash2 /></Button>}
                </div>
              </div>
            ))}
          </div>
          {!recordReference && <Pagination page={batchPage} total={batchResults.data?.total} onChange={setBatchPage} />}
        </section>
      )}
      {orgId && ["reports", "offers", "enquiries", "emails", "connections"].includes(view) && (canManageCertificates === undefined
        ? <p role="status" className="workspace-panel p-6 text-sm text-muted-foreground">Loading…</p>
        : !canManageCertificates ? <p className="workspace-panel p-6 text-sm">Only workspace admins can open this.</p> : (
          <Suspense fallback={<p role="status" className="workspace-panel p-6 text-sm text-muted-foreground">Loading…</p>}>
            {view === "reports" && <CertificateReport organizationId={orgId} issuer={orgName} />}
            {view === "offers" && <ScanOffers organizationId={orgId} issuer={orgName} />}
            {view === "enquiries" && <Enquiries organizationId={orgId} />}
            {view === "emails" && <EmailSettings organizationId={orgId} />}
            {view === "connections" && <Connections organizationId={orgId} />}
          </Suspense>
        ))}
      {/* Delete confirmation dialog */}
      <AlertDialog open={!!deleteBatchId} onOpenChange={(open) => { if (!open) setDeleteBatchId(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete batch "{deleteBatchName}"?</AlertDialogTitle>
            <AlertDialogDescription>
              This batch issued no certificates. Deleting it cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteBatch}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete template dialog */}
      <AlertDialog open={!!deleteTemplateId} onOpenChange={(open) => { if (!open) setDeleteTemplateId(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete template "{deleteTemplateName}"?</AlertDialogTitle>
            <AlertDialogDescription>This permanently deletes the template and its fields. Templates linked to issued certificates must be kept.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingTemplate}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteTemplate} disabled={deletingTemplate} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {deletingTemplate ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Rename template dialog */}
      <AlertDialog open={!!renameTemplateId} onOpenChange={(open) => { if (!open) setRenameTemplateId(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rename template</AlertDialogTitle>
            <AlertDialogDescription>Enter a new name for this template.</AlertDialogDescription>
          </AlertDialogHeader>
          <Input aria-label="Template name" value={renameValue} onChange={(e) => setRenameValue(e.target.value)} placeholder="Template name" className="mt-2" />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={renaming}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleRenameTemplate} disabled={renaming || !renameValue.trim()}>
              {renaming ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}Rename
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </div>
  );
};

function SearchBox({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="relative block w-full sm:max-w-xs">
      <span className="sr-only">{label}</span>
      <Search className="absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden="true" />
      <Input type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={label} className="bg-card pl-9" />
    </label>
  );
}

function ListError({ name, retry }: { name: string; retry: () => void }) {
  return (
    <p role="alert" className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
      Could not load {name}. <Button variant="outline" size="sm" onClick={retry}>Try again</Button>
    </p>
  );
}

function Pagination({ page, total, onChange }: { page: number; total?: number; onChange: (page: number) => void }) {
  const pages = Math.ceil((total ?? 0) / recordsPerPage);
  if (page === 0 && pages <= 1) return null;
  return (
    <nav aria-label="Record pages" className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
      <span>Page {page + 1}{pages > 0 && ` of ${pages}`}</span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={page === 0} onClick={() => onChange(page - 1)}>Previous</Button>
        <Button variant="outline" size="sm" disabled={page >= pages - 1} onClick={() => onChange(page + 1)}>Next</Button>
      </div>
    </nav>
  );
}

export default Dashboard;
