import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { format, parseISO } from "date-fns";
import { ArrowLeft, ArrowRight, Check, CheckCircle, Download, FileSpreadsheet, FileText, Loader2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import CSVUpload from "@/components/dashboard/CSVUpload";
import CertificatePreview, { type PreviewField } from "@/components/CertificatePreview";
import { DesignArtwork, SavedDesignArtwork } from "@/components/DesignGallery";
import { useCertificateGeneration } from "@/hooks/use-certificate-generation";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { builtInIssuanceTemplate, certificateDesigns, pendingDesignPrefix, type CertificateDesign } from "@/lib/certificate-designs";
import { builtInTemplateId, saveCertificateDesign } from "@/lib/save-certificate-design";
import { resolveWorkspace } from "@/lib/workspace";
import { sanitizeText } from "@/lib/certificate-layout";
import {
  certificateEntryFields, certificateGenerationConfig, mapCertificateRecipient,
  MAX_CERTIFICATE_BATCH_SIZE, normalizeSpreadsheetLabel as normalize, verificationFieldMapping, type IssuanceTemplate, type RecipientRow,
} from "@/lib/certificate-issuance";
import { buildQrDataUrl } from "@/lib/certificate-html-renderer";
import { certificateFileName, getCertificatePdf, saveCertificateFile } from "@/lib/certificate-download";
import { cn } from "@/lib/utils";

type Step = "choose" | "recipients" | "configure" | "preparing" | "generating" | "complete";
type GeneratedCertificate = {
  serialNumber: string;
  recipientName: string;
  pdfUrl: string;
  pdfBlob?: Blob;
};

const workflow = ["Choose design", "Add recipients", "Review", "Download"];
const stages: Record<Step, number> = { choose: 0, recipients: 1, configure: 2, preparing: 2, generating: 3, complete: 3 };
const starterFields: PreviewField[] = [
  { id: "starter_title", field_key: "starter_title", label: "Certificate{{title_suffix}}", x_position: 50, y_position: 33,
    font_size: 28, font_color: "#1d3941", font_weight: "normal", text_align: "center", max_width: null },
  { id: "starter_name", field_key: "recipient_name", label: "Recipient name", x_position: 50, y_position: 52,
    font_size: 40, font_color: "#172e36", font_weight: "bold", text_align: "center", max_width: null },
];

type AvailableDesign = { template: IssuanceTemplate; builtIn?: CertificateDesign };

const GenerateCertificates = () => {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const requestedTemplate = params.get("template");
  const requestedDesign = params.get("design");
  const [step, setStep] = useState<Step>("choose");
  const [entryMode, setEntryMode] = useState<"single" | "spreadsheet">("single");
  const [entry, setEntry] = useState<RecipientRow>({});
  const [spreadsheet, setSpreadsheet] = useState<{ filename: string; headers: string[]; rows: RecipientRow[] } | null>(null);
  const [columnOverrides, setColumnOverrides] = useState<Record<string, Record<string, string>>>({});
  const [mappedNameColumn, setMappedNameColumn] = useState("");
  const [mappedEmailColumn, setMappedEmailColumn] = useState("");
  const [mappedDesignColumn, setMappedDesignColumn] = useState("");
  const [designAssignments, setDesignAssignments] = useState(new Map<string, string>());
  const [reviewDesignId, setReviewDesignId] = useState("");
  const [batchName, setBatchName] = useState("");
  const [orgName, setOrgName] = useState("");
  const [orgColor, setOrgColor] = useState<string | null>(null);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [templates, setTemplates] = useState<Tables<"templates">[]>([]);
  const [presetIds, setPresetIds] = useState<Record<string, string>>({});
  const [loadedFields, setLoadedFields] = useState<{ key: string; fields: Map<string, PreviewField[]> | null }>();
  const [setupLoading, setSetupLoading] = useState(true);
  const [setupError, setSetupError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [retryFields, setRetryFields] = useState(0);
  const [formAttempted, setFormAttempted] = useState(false);
  const [issueError, setIssueError] = useState("");
  const [creditBalance, setCreditBalance] = useState<number | null>(null);
  const [refreshingCredits, setRefreshingCredits] = useState(false);
  const [publicFields, setPublicFields] = useState({ single: [] as string[], spreadsheet: [] as string[] });
  const [issueDate, setIssueDate] = useState(() => new Date());
  const [generatedCerts, setGeneratedCerts] = useState<GeneratedCertificate[]>([]);
  const [sampleQr, setSampleQr] = useState<string>();
  const [downloading, setDownloading] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  const { generateBatch, downloadBatchAsZip, generating, progress, total, hasPendingSubmission } = useCertificateGeneration();
  const userId = user?.id;

  useEffect(() => {
    if (previousStep.current === step) return;
    previousStep.current = step;
    heading.current?.focus();
  }, [step]);

  useEffect(() => {
    if (!userId) return;
    let active = true;

    async function init(workspaceUserId: string) {
      setSetupLoading(true);
      setSetupError(false);
      try {
        const org = await resolveWorkspace(workspaceUserId, requestedTemplate);
        const [{ data, error }, { data: issuer, error: issuerError }] = await Promise.all([
          supabase.from("templates").select("*").eq("organization_id", org.id).order("created_at", { ascending: false }),
          supabase.from("organizations").select("brand_primary_color").eq("id", org.id).single(),
        ]);
        if (error || issuerError) throw error ?? issuerError;
        const saved = (data ?? []).filter((template) => !template.name.startsWith(pendingDesignPrefix));
        const ids = Object.fromEntries(await Promise.all(certificateDesigns.map(async (design) => [design.id, await builtInTemplateId(org.id, design)])));
        if (!active) return;
        setOrgId(org.id);
        setOrgName(org.name);
        setOrgColor(issuer.brand_primary_color);
        setTemplates(saved);
        setPresetIds(ids);
        const direct = saved.find((template) => template.id === requestedTemplate)?.id;
        const design = certificateDesigns.find((item) => item.id === requestedDesign);
        const fromDesign = design && (saved.find((template) => template.id === ids[design.id])?.id ?? design.id);
        setTemplateId(direct ?? fromDesign ?? null);
        setStep(direct || fromDesign ? "recipients" : "choose");
      } catch {
        if (active) setSetupError(true);
      } finally {
        if (active) setSetupLoading(false);
      }
    }

    void init(userId);
    return () => { active = false; };
  }, [userId, requestedTemplate, requestedDesign, refresh]);

  useEffect(() => {
    if (!orgId) return;
    let active = true;
    void supabase.rpc("certificate_credit_balance", { _organization_id: orgId }).then(({ data }) => {
      if (active) setCreditBalance(data);
    });
    return () => { active = false; };
  }, [orgId]);

  const activeDesign = certificateDesigns.find((design) => design.id === templateId);
  const savedTemplate = templates.find((template) => template.id === templateId);
  const availableDesigns = useMemo(() => {
    const choices = new Map<string, AvailableDesign>();
    for (const design of certificateDesigns) {
      if (!templates.some(({ id }) => id === presetIds[design.id])) {
        choices.set(design.id, { template: builtInIssuanceTemplate(design), builtIn: design });
      }
    }
    for (const template of templates) choices.set(template.id, { template });
    return choices;
  }, [templates, presetIds]);

  const isSingle = entryMode === "single";
  const designColumn = isSingle ? "" : mappedDesignColumn;
  const nameColumn = isSingle ? "recipient_name" : mappedNameColumn;
  const emailColumn = isSingle ? "" : mappedEmailColumn;
  const { rows: csvRows, designValues, groups, rowDesignIds, unresolvedRows } = useMemo(() => {
    const rows = isSingle ? [entry] : spreadsheet?.rows ?? [];
    const designValues = new Map<string, number>();
    const groups = new Map<string, { sample: RecipientRow; count: number }>();
    const unresolvedRows: number[] = [];
    const rowDesignIds = rows.map((row, index) => {
      const value = designColumn ? row[designColumn]?.trim() ?? "" : "";
      if (designColumn && value) designValues.set(value, (designValues.get(value) ?? 0) + 1);
      const id = designColumn ? designAssignments.get(value) : templateId;
      if (!id || !availableDesigns.has(id)) {
        if (designColumn) unresolvedRows.push(index + 1);
        return null;
      }
      const group = groups.get(id);
      if (group) group.count++;
      else groups.set(id, { sample: row, count: 1 });
      return id;
    });
    return { rows, designValues, groups, rowDesignIds, unresolvedRows };
  }, [isSingle, entry, spreadsheet, designColumn, designAssignments, templateId, availableDesigns]);
  const neededIds = Array.from(groups.keys());
  if (!designColumn && templateId && !neededIds.length) neededIds.push(templateId);
  const fieldsKey = neededIds.filter((id) => availableDesigns.has(id) && !availableDesigns.get(id)?.builtIn).sort().join(",");

  useEffect(() => {
    if (!fieldsKey) return;
    let active = true;
    void Promise.all(fieldsKey.split(",").map(async (id) => {
      const { data, error } = await supabase.from("template_fields").select("*").eq("template_id", id).order("sort_order");
      if (error) throw error;
      return [id, data] as const;
    })).then(
      (entries) => { if (active) setLoadedFields({ key: fieldsKey, fields: new Map(entries) }); },
      () => { if (active) setLoadedFields({ key: fieldsKey, fields: null }); },
    );
    return () => { active = false; };
  }, [fieldsKey, retryFields]);

  const fieldError = !!fieldsKey && loadedFields?.key === fieldsKey && !loadedFields.fields;
  const defaultFields = activeDesign?.fields ?? (templateId && loadedFields?.key === fieldsKey ? loadedFields.fields?.get(templateId) : undefined);
  const entryFields = certificateEntryFields(defaultFields ?? []);
  const csvHeaders = isSingle ? ["recipient_name", ...entryFields.map(({ key }) => key)] : spreadsheet?.headers ?? [];
  const additionalPublicFields = csvHeaders.filter((header) => header !== nameColumn && header !== emailColumn
    && header !== designColumn && !["name", "recipientname", "email", "recipientemail", "mail"].includes(normalize(header)));
  const verificationFields = publicFields[entryMode].filter((header) => additionalPublicFields.includes(header));
  const designMappings = neededIds.flatMap((id) => {
    const design = availableDesigns.get(id);
    const fields = design?.builtIn?.fields ?? (loadedFields?.key === fieldsKey ? loadedFields.fields?.get(id) : undefined);
    if (!design || !fields) return [];
    const entryFields = certificateEntryFields(fields);
    const mapping = Object.fromEntries(entryFields.map(({ key, label }) => [
      key,
      isSingle ? key : columnOverrides[id]?.[key] ?? csvHeaders.find((header) => header !== designColumn
        && [key, label].some((item) => normalize(item) === normalize(header))) ?? "",
    ]));
    const visibleFields = (fields.length || design.template.background_url ? fields : starterFields)
      .filter((field) => field.field_key === "recipient_name" || mapping[field.field_key] || field.label.includes("{{"));
    const publicMapping = verificationFieldMapping(verificationFields, mapping);
    return [{ ...design, id, entryFields, mapping, visibleFields, publicMapping }];
  });
  const fieldsReady = designMappings.length === neededIds.length && !!neededIds.length;
  const previewDesign = designMappings.find(({ id }) => id === reviewDesignId) ?? designMappings[0];
  const group = previewDesign ? groups.get(previewDesign.id) : undefined;
  const summary = group && previewDesign
    ? mapCertificateRecipient(group.sample, nameColumn, emailColumn, previewDesign.mapping, previewDesign.publicMapping) : null;
  const showSampleQr = previewDesign?.template.show_qr_code !== false;
  useEffect(() => {
    if (step !== "configure" || !showSampleQr || sampleQr) return;
    let active = true;
    void buildQrDataUrl(new URL("/verify?preview=1", window.location.origin).href)
      .then((url) => { if (active) setSampleQr(url); }, () => {});
    return () => { active = false; };
  }, [step, showSampleQr, sampleQr]);

  const blankRows = !isSingle && nameColumn
    ? csvRows.flatMap((row, index) => sanitizeText(row[nameColumn]).trim() ? [] : [index + 1])
    : [];
  const nameError = isSingle && formAttempted && !sanitizeText(entry.recipient_name).trim()
    ? "Enter a recipient name."
    : !isSingle && formAttempted && !nameColumn ? "Choose the column that contains recipient names." : "";
  const labelName = defaultFields?.find((field) => field.field_key === "recipient_name")?.label;
  const recipientLabel = labelName && !labelName.includes("{{") ? labelName : "Recipient name";

  function selectDesign(id: string) {
    if (templateId !== id) setColumnOverrides({});
    setTemplateId(id);
    setFormAttempted(false);
  }

  function handleDataParsed(headers: string[], rows: RecipientRow[], filename: string) {
    setSpreadsheet({ filename, headers, rows });
    setMappedNameColumn(headers.find((header) =>
      ["name", "recipientname", "fullname", "studentname", "childname", "childsfullname"].includes(normalize(header)),
    ) ?? "");
    setMappedEmailColumn(headers.find((header) => ["email", "recipientemail", "mail"].includes(normalize(header))) ?? "");
    setMappedDesignColumn("");
    setDesignAssignments(new Map());
    setReviewDesignId("");
    setColumnOverrides({});
    setPublicFields((previous) => ({ ...previous, spreadsheet: [] }));
    setFormAttempted(false);
  }

  function review(event: FormEvent) {
    event.preventDefault();
    setFormAttempted(true);
    if (!fieldsReady || !nameColumn || !csvRows.length || csvRows.length > MAX_CERTIFICATE_BATCH_SIZE || blankRows.length
      || unresolvedRows.length || (isSingle && !sanitizeText(entry.recipient_name).trim())) {
      document.getElementById(isSingle ? "entry-recipient_name" : unresolvedRows.length ? "design-column" : "name-column")?.focus();
      return;
    }
    setIssueError("");
    setStep("configure");
  }

  const handleGenerate = async () => {
    if (generating || step !== "configure") return;
    if (!orgId || !user || !fieldsReady || !nameColumn || !csvRows.length || blankRows.length || unresolvedRows.length) return;
    setIssueError("");
    setStep("preparing");

    try {
      const designs = await Promise.all(designMappings.map(async (design) => ({
        selectionId: design.id,
        templateId: design.builtIn ? (await saveCertificateDesign(design.builtIn, orgId, user.id)).id : design.id,
        config: certificateGenerationConfig(design.template, design.visibleFields, orgName, orgColor, issueDate),
        verificationFields: design.publicMapping.map(({ key }) => key),
      })));
      const templateIds = new Map(designs.map((design) => [design.selectionId, design.templateId]));
      const byId = new Map(designMappings.map((design) => [design.id, design]));
      const rows = csvRows.map((row, index) => {
        const id = rowDesignIds[index];
        const design = id ? byId.get(id) : undefined;
        const templateId = id ? templateIds.get(id) : undefined;
        if (!design || !templateId) throw new Error(`Missing design for data row ${index + 1}.`);
        return {
          ...mapCertificateRecipient(row, nameColumn, emailColumn, design.mapping, design.publicMapping),
          templateId,
        };
      });
      setStep("generating");
      const results = await generateBatch({
        rows,
        designs: designs.map(({ templateId, config, verificationFields }) => ({ templateId, config, verificationFields })),
        organizationId: orgId,
        batchName: batchName || `Batch ${new Date().toLocaleDateString()}`,
      });
      const { data: remaining } = await supabase.rpc("certificate_credit_balance", { _organization_id: orgId });
      setCreditBalance(remaining);

      setGeneratedCerts(results.certificates);
      setStep("complete");

      if (results.failed > 0) {
        toast({
          title: "Generation complete with errors",
          description: `${results.success} succeeded, ${results.failed} failed`,
          variant: "destructive",
        });
      } else {
        toast({
          title: "All certificates generated!",
          description: `${results.success} certificates ready for download`,
        });
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      const { data: remaining } = await supabase.rpc("certificate_credit_balance", { _organization_id: orgId });
      if (remaining !== null) setCreditBalance(remaining);
      const message = error instanceof Error
        ? error.message
        : error && typeof error === "object" && "message" in error ? String(error.message) : "";
      const description = message || "Try again or choose another template.";
      setIssueError(description);
      toast({ title: "Could not issue these certificates", description, variant: "destructive" });
      setStep("configure");
    }
  };

  const downloadSingleCertificate = async (cert: GeneratedCertificate) => {
    try {
      const blob = cert.pdfBlob ?? await getCertificatePdf(cert.pdfUrl);
      saveCertificateFile(blob, certificateFileName(cert.recipientName, cert.serialNumber));
    } catch {
      toast({ title: "Could not download the PDF", description: "Try again in a moment.", variant: "destructive" });
    }
  };

  const handleDownloadZip = async () => {
    setDownloading(true);
    try {
      await downloadBatchAsZip(generatedCerts, batchName || "batch");
    } catch {
      toast({ title: "Could not download the batch", description: "Try again in a moment.", variant: "destructive" });
    } finally {
      setDownloading(false);
    }
  };



  async function refreshCredits() {
    if (!orgId) return;
    setRefreshingCredits(true);
    const { data, error } = await supabase.rpc("certificate_credit_balance", { _organization_id: orgId });
    if (error) setIssueError("Could not refresh your balance. Try again.");
    else {
      setCreditBalance(data);
      setIssueError("");
    }
    setRefreshingCredits(false);
  }

  const stage = stages[step];
  const count = csvRows.length;
  const lowCredits = !hasPendingSubmission && creditBalance !== null && creditBalance < count;
  const selectedArtwork = activeDesign ? <DesignArtwork design={activeDesign} />
    : savedTemplate ? <SavedDesignArtwork design={savedTemplate} /> : null;

  function columnSelect(id: string, label: string, selected: string, onChange: (value: string) => void, required = false) {
    return (
      <div className="min-w-0 space-y-2">
        <Label htmlFor={id}>{label}</Label>
        <select id={id} value={selected} onChange={(event) => onChange(event.target.value)}
          aria-required={required || undefined} aria-invalid={id === "name-column" && Boolean(nameError) || undefined}
          aria-describedby={id === "name-column" && nameError ? "recipient-name-error" : undefined}
          className="h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm">
          <option value="">{id === "design-column" ? "Use the selected design for every row" : required ? "Choose a column" : "Skip this field"}</option>
          {csvHeaders.filter((header) => id === "design-column" ? header !== nameColumn && header !== emailColumn : header !== designColumn)
            .map((header) => <option value={header} key={header}>{header}</option>)}
        </select>
        {id === "name-column" && nameError && <p id="recipient-name-error" role="alert" className="text-sm text-destructive">{nameError}</p>}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[78rem] px-4 py-7 sm:px-7 sm:py-9 lg:px-9">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Create certificate</h1>
        {creditBalance !== null && <Button variant="outline" size="sm" asChild><Link to="/billing">{creditBalance.toLocaleString("en-IN")} credits</Link></Button>}
      </header>

      <ol aria-label="Certificate steps" className="mb-7 grid grid-cols-4 gap-2 sm:gap-3">
        {workflow.map((label, index) => (
          <li key={label} aria-current={index === stage ? "step" : undefined}
            className={cn("flex min-w-0 flex-col gap-2 border-t-2 pt-2 text-xs font-semibold leading-tight text-muted-foreground sm:flex-row sm:items-center sm:text-sm",
              index <= stage && "border-primary/40", index === stage && "border-primary text-primary")}>
            <span aria-hidden="true" className={cn("grid size-6 shrink-0 place-items-center rounded-full bg-muted text-xs",
              index === stage && "bg-primary text-white", index < stage && "bg-secondary text-primary")}>
              {index < stage ? <Check className="size-3.5" /> : index + 1}
            </span>
            {label}
          </li>
        ))}
      </ol>

      {setupLoading ? <p className="workspace-panel p-5 text-sm text-muted-foreground" role="status">Preparing your workspace…</p>
      : setupError ? (
        <div role="alert" className="workspace-panel flex flex-wrap items-center justify-between gap-3 p-5 text-sm">
          <span>Could not prepare your workspace.</span><Button variant="outline" onClick={() => setRefresh((value) => value + 1)}>Try again</Button>
        </div>
      ) : null}

      {!setupLoading && !setupError && step === "choose" && (
        <section aria-labelledby="choose-design" className="space-y-5 pb-16 sm:pb-0">
          <h2 id="choose-design" ref={heading} tabIndex={-1} className="text-2xl font-extrabold tracking-tight">Choose a design</h2>
          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="sr-only">Built-in designs</legend>
            {certificateDesigns.filter((design) => !templates.some(({ id }) => id === presetIds[design.id])).map((design) => (
              <label key={design.id} className="workspace-panel group cursor-pointer overflow-hidden has-[:checked]:border-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary has-[:focus-visible]:ring-offset-2">
                <div className={cn("p-4 sm:p-3 xl:p-5", design.surface)}><DesignArtwork design={design} /></div>
                <span className="flex gap-3 p-4">
                  <input type="radio" name="certificate-design" checked={templateId === design.id} onChange={() => selectDesign(design.id)} />
                  <span className="min-w-0"><span className="block font-bold leading-tight">{design.name}</span><span className="mt-1 block text-xs text-muted-foreground">{design.category}</span></span>
                </span>
              </label>
            ))}
          </fieldset>
          {templates.length > 0 && (
            <fieldset className="grid gap-4 sm:grid-cols-3">
              <legend className="mb-3 text-lg font-extrabold">Saved templates</legend>
              {templates.map((template) => (
                <label key={template.id} className="workspace-panel cursor-pointer overflow-hidden has-[:checked]:border-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary has-[:focus-visible]:ring-offset-2">
                  <span className="block bg-muted p-4"><SavedDesignArtwork design={template} /></span>
                  <span className="flex items-center gap-3 p-4">
                    <input type="radio" name="certificate-design" checked={templateId === template.id} onChange={() => selectDesign(template.id)} />
                    <span className="min-w-0 break-words font-bold">{template.name}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          <div className="fixed inset-x-0 bottom-0 z-20 flex flex-wrap items-center gap-3 border-t bg-card px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:static sm:border-none sm:bg-transparent sm:p-0">
            <Button onClick={() => setStep("recipients")} disabled={!templateId}>Continue <ArrowRight /></Button>
            {savedTemplate && <Button variant="ghost" asChild><Link to={`/templates/${savedTemplate.id}/edit?from=generate`}>Edit design</Link></Button>}
          </div>
        </section>
      )}

      {!setupLoading && !setupError && step === "recipients" && (
        <section aria-labelledby="recipient-heading" className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_17rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="workspace-panel p-4 sm:p-6">
            <h2 id="recipient-heading" ref={heading} tabIndex={-1} className="text-2xl font-extrabold tracking-tight">Add recipients</h2>
            <div role="group" aria-label="How to add recipients" className="my-5 flex flex-wrap gap-2">
              <Button variant={isSingle ? "secondary" : "outline"} aria-pressed={isSingle} onClick={() => { setEntryMode("single"); setFormAttempted(false); }}><UserRound /> One recipient</Button>
              <Button variant={isSingle ? "outline" : "secondary"} aria-pressed={!isSingle} onClick={() => { setEntryMode("spreadsheet"); setFormAttempted(false); }}><FileSpreadsheet /> Upload spreadsheet</Button>
            </div>
            {fieldError && (
              <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
                Could not load template fields. <Button variant="outline" onClick={() => {
                  setLoadedFields(undefined);
                  setRetryFields((value) => value + 1);
                }}>Try again</Button>
              </div>
            )}
            {!fieldsReady && !!fieldsKey && !fieldError && <p className="text-sm text-muted-foreground" role="status">Loading template fields…</p>}
            <form onSubmit={review} noValidate className="space-y-5">
              {isSingle ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  {[{ key: "recipient_name", label: recipientLabel }, ...entryFields].map(({ key, label }) => (
                    <div key={key} className="min-w-0 space-y-2">
                      <Label htmlFor={`entry-${key}`} className={cn(key !== "recipient_name" && "capitalize")}>{label}</Label>
                      <Input id={`entry-${key}`} value={entry[key] ?? ""} required={key === "recipient_name"} autoComplete="off"
                        aria-invalid={key === "recipient_name" && Boolean(nameError) || undefined}
                        aria-describedby={key === "recipient_name" && nameError ? "recipient-name-error" : undefined}
                        onChange={(event) => setEntry((previous) => ({ ...previous, [key]: event.target.value }))} />
                      {key === "recipient_name" && nameError && <p id="recipient-name-error" role="alert" className="text-sm text-destructive">{nameError}</p>}
                    </div>
                  ))}
                </div>
              ) : (
                <>
                  <CSVUpload onDataParsed={handleDataParsed} uploadedFile={spreadsheet ? { name: spreadsheet.filename, rows: spreadsheet.rows.length } : null} />
                  {spreadsheet && (
                    <>
                      <fieldset className="grid gap-4 sm:grid-cols-2">
                        <legend className="mb-3 text-lg font-bold">Match spreadsheet columns</legend>
                        {columnSelect("name-column", "Column with recipient names", nameColumn, setMappedNameColumn, true)}
                        {columnSelect("email-column", "Email column (optional)", emailColumn, setMappedEmailColumn)}
                        {columnSelect("design-column", "Design column (optional)", designColumn, (column) => {
                          setMappedDesignColumn(column);
                          setDesignAssignments(new Map());
                          setColumnOverrides({});
                        })}
                      </fieldset>
                      {designValues.size > 0 && (
                        <fieldset className="grid gap-3">
                          <legend className="mb-3 text-lg font-bold">Assign spreadsheet values to designs</legend>
                          {Array.from(designValues, ([value, rows], index) => (
                            <div key={value} className="grid items-center gap-2 sm:grid-cols-2">
                              <Label htmlFor={`assign-design-${index}`} className="break-words">{value} · {rows} {rows === 1 ? "row" : "rows"}</Label>
                              <select id={`assign-design-${index}`} value={designAssignments.get(value) ?? ""}
                                className="h-10 min-w-0 rounded-lg border border-input bg-card px-3 text-sm"
                                onChange={(event) => {
                                  const id = event.target.value;
                                  setDesignAssignments((previous) => new Map(previous).set(value, id));
                                }}>
                                <option value="">Choose a design</option>
                                {Array.from(availableDesigns, ([id, design]) => <option key={id} value={id}>{design.template.name}</option>)}
                              </select>
                            </div>
                          ))}
                        </fieldset>
                      )}
                      {designMappings.filter(({ entryFields }) => entryFields.length > 0).map(({ id, template, entryFields, mapping }) => (
                        <fieldset key={id} className="grid gap-4 sm:grid-cols-2">
                          <legend className="mb-3 font-bold">{template.name} fields</legend>
                          {entryFields.map(({ key, label }) => (
                            <div key={key} className="min-w-0 capitalize">
                              {columnSelect(`column-${id}-${key}`, label, mapping[key], (column) =>
                                setColumnOverrides((previous) => ({ ...previous, [id]: { ...previous[id], [key]: column } })))}
                            </div>
                          ))}
                        </fieldset>
                      ))}
                    </>
                  )}
                  {unresolvedRows.length > 0 && (
                    <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                      Missing design assignments for {unresolvedRows.length === 1 ? "data row" : "data rows"} {unresolvedRows.slice(0, 20).join(", ")}
                      {unresolvedRows.length > 20 ? ` and ${unresolvedRows.length - 20} more` : ""}. Assign every value and fill any blank design cells.
                    </p>
                  )}
                  {count > MAX_CERTIFICATE_BATCH_SIZE && (
                    <p role="alert" className="text-sm text-destructive">Upload up to {MAX_CERTIFICATE_BATCH_SIZE.toLocaleString("en-IN")} recipients per batch.</p>
                  )}
                  {blankRows.length > 0 && (
                    <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                      Missing recipient names in {blankRows.length === 1 ? "data row" : "data rows"} {blankRows.slice(0, 20).join(", ")}{blankRows.length > 20 ? ` and ${blankRows.length - 20} more` : ""}.
                      Fill in the missing names and upload the corrected file.
                    </p>
                  )}
                </>
              )}
              <div className="flex flex-wrap gap-2 border-t pt-4">
                <Button type="button" variant="outline" onClick={() => setStep("choose")}><ArrowLeft /> Back</Button>
                <Button type="submit" disabled={!fieldsReady || count > MAX_CERTIFICATE_BATCH_SIZE || !!unresolvedRows.length || (!isSingle && !spreadsheet)}>
                  {isSingle ? "Review certificate" : "Review certificates"} <ArrowRight />
                </Button>
              </div>
            </form>
          </div>
          {selectedArtwork && (
            <aside className="workspace-panel h-fit space-y-3 bg-muted p-4 sm:p-5" aria-label="Selected design">
              <h3 className="font-bold">{savedTemplate?.name ?? activeDesign?.name}</h3>
              {selectedArtwork}
            </aside>
          )}
        </section>
      )}

      {step === "configure" && previewDesign && summary && (
        <section aria-labelledby="review-heading" className="space-y-5">
          <h2 id="review-heading" ref={heading} tabIndex={-1} className="text-2xl font-extrabold tracking-tight">{count === 1 ? "Review your certificate" : "Review your certificates"}</h2>
          <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_16rem] xl:grid-cols-[minmax(0,1fr)_20rem]">
            <figure className="workspace-panel min-w-0 overflow-hidden">
              <figcaption className="space-y-2 break-words px-4 py-3 text-sm font-semibold">
                {designMappings.length > 1 && (
                  <div className="grid gap-1">
                    <Label htmlFor="review-design">Preview by design</Label>
                    <select id="review-design" className="w-fit max-w-full rounded-lg border border-input bg-card px-2 py-1"
                      value={previewDesign.id} onChange={(event) => setReviewDesignId(event.target.value)}>
                      {designMappings.map(({ id, template }) => <option key={id} value={id}>{template.name} · {groups.get(id)?.count}</option>)}
                    </select>
                  </div>
                )}
                <span>{summary.recipientName}{count > 1 && " · Sample recipient"}</span>
              </figcaption>
              <div className="studio-grid bg-muted p-3 sm:p-5">
                <div className="overflow-hidden rounded-sm shadow-md">
                  <CertificatePreview template={previewDesign.template} fields={previewDesign.visibleFields} recipientData={summary.recipientData}
                    recipientName={summary.recipientName} orgName={orgName} orgColor={orgColor}
                    certificateId="CERT-PREVIEW" qrDataUrl={sampleQr} />
                </div>
              </div>
            </figure>
            <div className="workspace-panel space-y-4 p-4 sm:p-5">
              <h3 className="font-extrabold">Issuance summary</h3>
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between gap-2"><dt>Recipients</dt><dd className="font-bold">{count.toLocaleString("en-IN")}</dd></div>
                {designMappings.length > 1 && <div className="flex justify-between gap-2"><dt>Designs</dt><dd className="font-bold">{designMappings.length}</dd></div>}
                <div className="flex justify-between gap-2"><dt>Credits required</dt><dd className="font-bold">{count.toLocaleString("en-IN")}</dd></div>
                <div className="flex justify-between gap-2 text-muted-foreground"><dt>Credits available</dt><dd>{creditBalance?.toLocaleString("en-IN") ?? "—"}</dd></div>
              </dl>
              {lowCredits && (
                <div className="space-y-2 border-t pt-3 text-sm">
                  <p role="status">Add credits to issue these certificates.</p>
                  <Button asChild variant="outline" className="w-full"><Link to="/billing" target="_blank" rel="noopener">Get more credits</Link></Button>
                  <Button variant="ghost" className="w-full" disabled={refreshingCredits} onClick={() => void refreshCredits()}>Refresh balance</Button>
                </div>
              )}
              <Button className="w-full" onClick={() => void handleGenerate()} disabled={generating || lowCredits}>
                <FileText /> {count === 1 ? "Issue certificate" : `Issue ${count.toLocaleString("en-IN")} certificates`}
              </Button>
              {issueError && <p role="alert" className="text-sm text-destructive">{issueError}</p>}
            </div>
          </div>

          <details className="workspace-panel p-4">
            <summary className="cursor-pointer text-sm font-bold">Issue date and issuer</summary>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {!isSingle && (
                <div className="space-y-2"><Label htmlFor="batch-name">Batch name</Label><Input id="batch-name" value={batchName}
                  placeholder="e.g. Spring cohort" onChange={(event) => setBatchName(event.target.value)} /></div>
              )}
              <div className="space-y-2"><Label htmlFor="issue-org">Organization name on the PDF</Label><Input id="issue-org" value={orgName}
                onChange={(event) => setOrgName(event.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="issue-date">Issue date</Label><Input type="date" id="issue-date" value={format(issueDate, "yyyy-MM-dd")}
                onChange={(event) => { if (event.target.value && !Number.isNaN(parseISO(event.target.value).getTime())) setIssueDate(parseISO(event.target.value)); }} /></div>
            </div>
          </details>

          <details className="workspace-panel p-4">
            <summary className="cursor-pointer text-sm font-bold">Public QR details</summary>
            <p className="mt-3 text-sm text-muted-foreground">Verification shows the recipient name, issuer, issue date, and status. Select extra details only if they can be public.</p>
            {additionalPublicFields.length > 0 && (
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {additionalPublicFields.map((header) => (
                  <label key={header} className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg border p-2.5 text-sm hover:bg-muted">
                    <Checkbox checked={verificationFields.includes(header)} onCheckedChange={(checked) => setPublicFields((previous) => ({
                      ...previous, [entryMode]: checked === true ? [...previous[entryMode], header] : previous[entryMode].filter((field) => field !== header),
                    }))} />
                    <span className="min-w-0 break-words capitalize">{header.replace(/_/g, " ")}</span>
                  </label>
                ))}
              </div>
            )}
          </details>

          {!isSingle && (
            <div className="workspace-panel overflow-hidden">
              <h3 className="border-b px-4 py-3 text-sm font-bold">Recipients ({count.toLocaleString("en-IN")})</h3>
              <div role="region" aria-label="Spreadsheet recipient rows" tabIndex={0} className="max-h-72 overflow-auto focus-visible:outline-offset-[-3px]">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-muted"><tr>{csvHeaders.map((header) => <th scope="col" className="whitespace-nowrap px-3 py-2" key={header}>{header}</th>)}</tr></thead>
                  <tbody className="divide-y">{csvRows.map((row, index) => <tr key={index}>
                    {csvHeaders.map((header) => <td key={header} className="whitespace-nowrap px-3 py-2">{row[header] || "—"}</td>)}
                  </tr>)}</tbody>
                </table>
              </div>
            </div>
          )}

          <Button variant="outline" onClick={() => setStep("recipients")}><ArrowLeft /> Back to recipients</Button>
        </section>
      )}

      {(step === "preparing" || step === "generating") && (
        <div role="status" className="workspace-panel space-y-4 px-4 py-14 text-center">
          <Loader2 className="mx-auto size-10 animate-spin text-primary" />
          <h2 ref={heading} tabIndex={-1} className="text-2xl font-extrabold">{step === "preparing" ? "Preparing certificates" : "Issuing certificates"}</h2>
          <p className="text-sm text-muted-foreground">{step === "preparing" ? "Checking credits and queueing your batch…" : `${progress} of ${total} recipients processed`}</p>
          {step === "generating" && <Progress aria-label="Issuance progress" value={total ? Math.min(100, progress / total * 100) : 0} className="mx-auto max-w-xs" />}
          {step === "generating" && <p className="text-sm text-muted-foreground">You can close this tab; generation continues in the background.</p>}
        </div>
      )}

      {step === "complete" && (
        <section className="workspace-panel space-y-5 p-5 text-center sm:p-10" aria-labelledby="download-heading">
          <span className="mx-auto grid size-14 place-items-center rounded-full bg-secondary text-primary"><CheckCircle className="size-7" /></span>
          <div>
            <h2 id="download-heading" ref={heading} tabIndex={-1} className="text-3xl font-extrabold tracking-tight">
              {generatedCerts.length === 1 ? "Certificate ready" : generatedCerts.length ? "Certificates ready" : "No certificates issued"}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">{generatedCerts.length} of {count} issued</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            {isSingle && generatedCerts.length === 1 && <Button onClick={() => void downloadSingleCertificate(generatedCerts[0])}><Download /> Download PDF</Button>}
            {!isSingle && generatedCerts.length > 0 && <Button disabled={downloading} onClick={() => void handleDownloadZip()}>
              {downloading ? <Loader2 className="animate-spin" /> : <Download />}{downloading ? "Preparing ZIP…" : "Download ZIP"}
            </Button>}
            {!generatedCerts.length && <Button variant="outline" onClick={() => setStep("configure")}>Back to review</Button>}
            <Button variant="outline" asChild><Link to="/dashboard">Back to workspace</Link></Button>
          </div>
          {!isSingle && generatedCerts.length > 0 && (
            <ul aria-label="Issued certificates" className="mx-auto max-h-72 max-w-2xl divide-y overflow-auto rounded-xl border text-left">
              {generatedCerts.slice(0, 100).map((cert) => (
                <li key={cert.serialNumber} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div className="min-w-0"><p className="break-words font-semibold">{cert.recipientName}</p><p className="break-all text-xs text-muted-foreground">{cert.serialNumber}</p></div>
                  <Button variant="outline" size="sm" aria-label={`Download PDF for ${cert.recipientName}`} onClick={() => void downloadSingleCertificate(cert)}><Download /> PDF</Button>
                </li>
              ))}
              {generatedCerts.length > 100 && (
                <li className="p-3 text-center text-xs text-muted-foreground">Showing the first 100 of {generatedCerts.length.toLocaleString("en-IN")}. Download the ZIP for the full batch.</li>
              )}
            </ul>
          )}
        </section>
      )}
    </div>
  );
};

export default GenerateCertificates;
