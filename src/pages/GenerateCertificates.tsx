import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { format, parseISO } from "date-fns";
import { ArrowLeft, ArrowRight, Check, CheckCircle, Download, FileSpreadsheet, FileText, Loader2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BatchZipButton } from "@/components/BatchZipButton";
import CSVUpload from "@/components/dashboard/CSVUpload";
import CertificatePreview, { type PreviewField } from "@/components/CertificatePreview";
import { DesignArtwork, DesignGroupPicker, SavedDesignArtwork } from "@/components/DesignGallery";
import { FeedbackCard } from "@/components/Feedback";
import { ExtraPages, PagesPreview } from "@/components/ExtraPages";
import { BatchEmails } from "@/components/BatchActivityDialog";
import { BatchWhatsApp } from "@/components/WhatsAppDelivery";
import { UsageMeter, UsageNotice, useCertificateUsage } from "@/components/UsageMeter";
import { NameListSuggestion, NameSuggestion } from "@/components/NameSuggestion";
import { certificateEmailEnabled } from "@/lib/certificate-email";
import { certificateWhatsAppEnabled } from "@/lib/certificate-whatsapp";
import { count as amount, creditUse, hasGrowthPlan, loadCertificateUsage, longDate, usagePrompt } from "@/lib/usage";
import { useCertificateGeneration } from "@/hooks/use-certificate-generation";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { builtInIssuanceTemplate, certificateDesigns, designGroups, pendingDesignPrefix, type CertificateDesign } from "@/lib/certificate-designs";
import { builtInTemplateId, saveCertificateDesign } from "@/lib/save-certificate-design";
import { defaultWorkspaceName, resolveWorkspace } from "@/lib/workspace";
import { checkFit, READABLE_SIZE, type FieldFit } from "@/lib/certificate-fit";
import { sanitizeText } from "@/lib/certificate-layout";
import { loadCertificateTextFonts } from "@/lib/certificate-text";
import {
  certificateEntryFields, certificateGenerationConfig, mapCertificateRecipient,
  MAX_CERTIFICATE_BATCH_SIZE, normalizeSpreadsheetLabel as normalize, verificationFieldMapping, type IssuanceTemplate, type RecipientRow,
} from "@/lib/certificate-issuance";
import { buildPage, guessRole, pageHeaders, pageLimit, pageProblems, type PageDraft } from "@/lib/extra-pages";
import { useFeatures } from "@/lib/features";
import { buildQrDataUrl } from "@/lib/certificate-html-renderer";
import type { GenerationConfig } from "@/lib/certificate-generator";
import { batchCertificates, saveCertificatePdf, type CertificateRecord } from "@/lib/certificate-pdf-source";
import { issuingOrigin } from "@/lib/verify-link";
import { listRows, repeatedRows } from "@/lib/spreadsheet";
import { cn, errorMessage } from "@/lib/utils";

type Step = "choose" | "recipients" | "configure" | "preparing" | "generating" | "complete";

const workflow = ["Choose design", "Add recipients", "Review", "Download"];
const stages: Record<Step, number> = { choose: 0, recipients: 1, configure: 2, preparing: 2, generating: 3, complete: 3 };
const starterFields: PreviewField[] = [
  { id: "starter_title", field_key: "starter_title", label: "Certificate{{title_suffix}}", x_position: 50, y_position: 33,
    font_size: 28, font_color: "#1d3941", font_weight: "normal", text_align: "center", max_width: null },
  { id: "starter_name", field_key: "recipient_name", label: "Recipient name", x_position: 50, y_position: 52,
    font_size: 40, font_color: "#172e36", font_weight: "bold", text_align: "center", max_width: null },
];

/** Where this browser remembers the columns chosen for files with these headings. */
const columnsKey = (headers: string[]) => `qertiva-columns:${JSON.stringify(headers)}`;

/** Saved with each certificate that has extra pages, so the verification page says which pages belong to it. */
const includedPages = "Included pages";

type AvailableDesign = { template: IssuanceTemplate; builtIn?: CertificateDesign };

const GenerateCertificates = () => {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const requestedTemplate = params.get("template");
  const requestedDesign = params.get("design");
  const [step, setStep] = useState<Step>("choose");
  const [entryMode, setEntryMode] = useState<"single" | "spreadsheet">("single");
  const [entry, setEntry] = useState<RecipientRow>({});
  const [spreadsheet, setSpreadsheet] = useState<{ filename: string; headers: string[]; rows: RecipientRow[]; uploaded: RecipientRow[]; numbers: number[] } | null>(null);
  const [leftOut, setLeftOut] = useState(new Set<number>());
  const [keepRepeats, setKeepRepeats] = useState(false);
  const [columnOverrides, setColumnOverrides] = useState<Record<string, Record<string, string>>>({});
  const [mappedNameColumn, setMappedNameColumn] = useState("");
  const [mappedEmailColumn, setMappedEmailColumn] = useState("");
  const [mappedPhoneColumn, setMappedPhoneColumn] = useState("");
  const [mappedDesignColumn, setMappedDesignColumn] = useState("");
  const [designAssignments, setDesignAssignments] = useState(new Map<string, string>());
  const [reviewDesignId, setReviewDesignId] = useState("");
  const [fits, setFits] = useState<Map<string, FieldFit[]> | null>(null);
  const [reviewField, setReviewField] = useState("");
  const [batchName, setBatchName] = useState("");
  const [orgName, setOrgName] = useState("");
  const [workspaceUnnamed, setWorkspaceUnnamed] = useState(false);
  const [orgNameError, setOrgNameError] = useState(false);
  const [orgColor, setOrgColor] = useState<string | null>(null);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [designGroup, setDesignGroup] = useState(designGroups[0].id);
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
  const [publicFields, setPublicFields] = useState({ single: [] as string[], spreadsheet: [] as string[] });
  const [pageDrafts, setPageDrafts] = useState<PageDraft[]>([]);
  const [issueDate, setIssueDate] = useState(() => new Date());
  const [validUntil, setValidUntil] = useState("");
  const [issuedBatchId, setIssuedBatchId] = useState<string | null>(null);
  const issued = useQuery({
    queryKey: ["issued-certificates", issuedBatchId],
    enabled: issuedBatchId !== null,
    queryFn: () => batchCertificates(issuedBatchId!, 0, 100),
  });
  const [sampleQr, setSampleQr] = useState<string>();
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  const { issueBatch, generating, hasPendingSubmission } = useCertificateGeneration();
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
        setOrgName(org.name === defaultWorkspaceName ? "" : org.name);
        setWorkspaceUnnamed(org.name === defaultWorkspaceName);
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

  const usage = useCertificateUsage(orgId);
  const creditBalance = usage.data?.available ?? null;
  const features = useFeatures();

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
  const phoneColumn = isSingle ? "" : mappedPhoneColumn;
  const { rows: csvRows, numbers, designValues, groups, rowDesignIds, unresolvedRows } = useMemo(() => {
    const kept = (spreadsheet?.numbers ?? []).flatMap((number, index) => leftOut.has(number) ? [] : [{ number, row: spreadsheet!.rows[index] }]);
    const rows = isSingle ? [entry] : kept.map(({ row }) => row);
    const numbers = kept.map(({ number }) => number);
    const designValues = new Map<string, number>();
    const groups = new Map<string, { sample: RecipientRow; count: number }>();
    const unresolvedRows: number[] = [];
    const rowDesignIds = rows.map((row, index) => {
      const value = designColumn ? row[designColumn]?.trim() ?? "" : "";
      if (designColumn && value) designValues.set(value, (designValues.get(value) ?? 0) + 1);
      const id = designColumn ? designAssignments.get(value) : templateId;
      if (!id || !availableDesigns.has(id)) {
        if (designColumn) unresolvedRows.push(numbers[index]);
        return null;
      }
      const group = groups.get(id);
      if (group) group.count++;
      else groups.set(id, { sample: row, count: 1 });
      return id;
    });
    return { rows, numbers, designValues, groups, rowDesignIds, unresolvedRows };
  }, [isSingle, entry, spreadsheet, leftOut, designColumn, designAssignments, templateId, availableDesigns]);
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
  const additionalPublicFields = csvHeaders.filter((header) => header !== nameColumn && header !== emailColumn && header !== phoneColumn
    && header !== designColumn && !["name", "recipientname", "email", "recipientemail", "mail"].includes(normalize(header)));
  const extraPages = features.extra_pages && !isSingle ? pageDrafts : [];
  const pageColumns = csvHeaders.filter((header) => header !== nameColumn && header !== emailColumn && header !== phoneColumn);
  const problemsByPage = new Map(extraPages.map((page) => [page.id, pageProblems(page, pageColumns, nameColumn)]));
  const pagesNeedWork = [...problemsByPage.values()].some((problems) => problems.length > 0);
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
    // The columns the extra pages print are saved with each recipient too. Only the ones chosen as public are shown when someone verifies.
    const privateColumns = pageColumns.filter((header) => !verificationFields.includes(header) && extraPages.some((page) => pageHeaders(page, [header]).length));
    const savedMapping = verificationFieldMapping([...verificationFields, ...privateColumns], mapping);
    const publicMapping = savedMapping.slice(0, verificationFields.length);
    const keys = new Map(savedMapping.map(({ header, key }) => [header, key]));
    const pages = extraPages.map((page) => buildPage(page, pageColumns, nameColumn, (header) => keys.get(header)!));
    return [{ ...design, id, entryFields, mapping, visibleFields, publicMapping, savedMapping, pages }];
  });
  const fieldsReady = designMappings.length === neededIds.length && !!neededIds.length;
  const previewDesign = designMappings.find(({ id }) => id === reviewDesignId) ?? designMappings[0];
  const group = previewDesign ? groups.get(previewDesign.id) : undefined;
  const previewFits = (previewDesign && fits?.get(previewDesign.id)) ?? [];
  const previewFit = previewFits.find(({ key }) => key === reviewField) ?? previewFits[0];
  const tooLong = designMappings.flatMap(({ id, template }) => (fits?.get(id) ?? []).filter(({ state }) => state !== "fits").map((fit) => ({ ...fit, design: template.name })));
  const summary = group && previewDesign
    ? mapCertificateRecipient(previewFit ? csvRows[previewFit.row] : group.sample, nameColumn, emailColumn, previewDesign.mapping, previewDesign.savedMapping, phoneColumn) : null;
  const showSampleQr = previewDesign?.template.show_qr_code !== false;
  useEffect(() => {
    if (step !== "configure" || !showSampleQr || sampleQr) return;
    let active = true;
    void buildQrDataUrl(new URL("/verify?preview=1", window.location.origin).href)
      .then((url) => { if (active) setSampleQr(url); }, () => {});
    return () => { active = false; };
  }, [step, showSampleQr, sampleQr]);

  const blankRows = !isSingle && nameColumn
    ? csvRows.flatMap((row, index) => sanitizeText(row[nameColumn]).trim() ? [] : [numbers[index]])
    : [];
  // Compares names as uploaded: Tamil spells some different English names the same way, and those are not repeats.
  const repeats = useMemo(() => {
    if (isSingle || !nameColumn || !spreadsheet) return [];
    const uploaded = spreadsheet.uploaded.filter((_, index) => !leftOut.has(spreadsheet.numbers[index]));
    return repeatedRows(uploaded, nameColumn, emailColumn).map((index) => numbers[index]);
  }, [isSingle, spreadsheet, leftOut, nameColumn, emailColumn, numbers]);
  const undecidedRepeats = keepRepeats ? [] : repeats;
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

  function handleDataParsed(headers: string[], rows: RecipientRow[], filename: string, numbers: number[]) {
    setSpreadsheet({ filename, headers, rows, uploaded: rows, numbers });
    setLeftOut(new Set());
    setKeepRepeats(false);
    const saved: { name?: string; email?: string } = JSON.parse(localStorage.getItem(columnsKey(headers)) ?? "{}");
    setMappedNameColumn(saved.name ?? headers.find((header) =>
      ["name", "recipientname", "fullname", "studentname", "childname", "childsfullname"].includes(normalize(header)),
    ) ?? "");
    setMappedEmailColumn(saved.email ?? headers.find((header) => ["email", "recipientemail", "mail"].includes(normalize(header))) ?? "");
    setMappedPhoneColumn(!certificateWhatsAppEnabled ? "" : headers.find((header) =>
      ["whatsapp", "whatsappnumber", "phone", "phonenumber", "mobile", "mobilenumber"].includes(normalize(header))) ?? "");
    setMappedDesignColumn("");
    setDesignAssignments(new Map());
    setReviewDesignId("");
    setColumnOverrides({});
    setPageDrafts((previous) => previous.map((page) => ({
      ...page, roles: Object.fromEntries(headers.map((header) => [header, page.roles[header] ?? guessRole(header, page.kind, rows)])),
    })));
    setPublicFields((previous) => ({ ...previous, spreadsheet: [] }));
    setFormAttempted(false);
  }

  async function review(event: FormEvent) {
    event.preventDefault();
    setFormAttempted(true);
    if (!fieldsReady || !nameColumn || !csvRows.length || csvRows.length > MAX_CERTIFICATE_BATCH_SIZE || blankRows.length
      || undecidedRepeats.length || unresolvedRows.length || (isSingle && !sanitizeText(entry.recipient_name).trim())) {
      document.getElementById(isSingle ? "entry-recipient_name" : blankRows.length || undecidedRepeats.length ? "leave-out-rows" : unresolvedRows.length ? "design-column" : "name-column")?.focus();
      return;
    }
    if (pagesNeedWork) return; // each problem is shown on its page
    if (!isSingle && spreadsheet) localStorage.setItem(columnsKey(spreadsheet.headers), JSON.stringify({ name: nameColumn, email: emailColumn }));
    setIssueError("");
    setReviewField("");
    try {
      await loadCertificateTextFonts(JSON.stringify(csvRows));
      const checked = new Map(designMappings.map(({ id, template, visibleFields, mapping, savedMapping }) => {
        const rows = csvRows.flatMap((_, index) => rowDesignIds[index] === id ? [index] : []);
        const recipients = rows.map((index) => mapCertificateRecipient(csvRows[index], nameColumn, emailColumn, mapping, savedMapping, phoneColumn));
        return [id, checkFit(template, visibleFields, recipients).map((fit) => ({ ...fit, row: rows[fit.row], rows: fit.rows.map((row) => rows[row]) }))];
      }));
      setFits(checked);
      // Open on the design with the worst problem. Each design opens on its hardest row.
      const worst = ["over", "small"].flatMap((state) => [...checked].filter(([, [hardest]]) => hardest?.state === state))[0];
      setReviewDesignId(worst?.[0] ?? "");
    } catch {
      setFits(null);
    }
    setStep("configure");
  }

  const batchConfig = (design: (typeof designMappings)[number], issuerName: string): GenerationConfig => ({
    ...certificateGenerationConfig(design.template, design.visibleFields, issuerName, orgColor, issueDate),
    showQertiva: !hasGrowthPlan(usage.data), ...(design.pages.length && { pages: design.pages }),
  });

  const handleGenerate = async () => {
    if (generating || step !== "configure") return;
    if (!orgId || !user || !fieldsReady || !nameColumn || !csvRows.length || blankRows.length || undecidedRepeats.length || unresolvedRows.length || pagesNeedWork) return;
    const issuerName = sanitizeText(orgName).trim();
    if (!issuerName) {
      setOrgNameError(true);
      document.getElementById("issue-org")?.focus();
      return;
    }
    setIssueError("");
    setStep("preparing");

    try {
      const origin = issuingOrigin();
      // The typed name, or a colleague issuing meanwhile, can lower the free allowance. Never use more bought credits than were shown.
      if (use && creditUse(await loadCertificateUsage(orgId, issuerName), count).paid > use.paid) {
        throw new Error("Fewer free certificates are left than this page showed. Check what this will use, then issue again.");
      }
      const designs = await Promise.all(designMappings.map(async (design) => ({
        selectionId: design.id,
        templateId: design.builtIn ? (await saveCertificateDesign(design.builtIn, orgId, user.id)).id : design.id,
        config: batchConfig(design, issuerName),
        verificationFields: [...design.publicMapping.map(({ key }) => key), ...(design.pages.length ? [includedPages] : [])],
      })));
      const templateIds = new Map(designs.map((design) => [design.selectionId, design.templateId]));
      const byId = new Map(designMappings.map((design) => [design.id, design]));
      const rows = csvRows.map((row, index) => {
        const id = rowDesignIds[index];
        const design = id ? byId.get(id) : undefined;
        const templateId = id ? templateIds.get(id) : undefined;
        if (!design || !templateId) throw new Error(`Missing design for data row ${index + 1}.`);
        const recipient = mapCertificateRecipient(row, nameColumn, emailColumn, design.mapping, design.savedMapping, phoneColumn);
        if (design.pages.length) recipient.recipientData[includedPages] = design.pages.map(({ title }) => title).join(", ");
        return { ...recipient, templateId };
      });
      // Check that this device can load the artwork before any credits are used.
      const { prepareCertificateRenderer } = await import("@/lib/certificate-generator");
      for (const { config } of designs) await prepareCertificateRenderer(config, origin);
      setStep("generating");
      const batchId = await issueBatch({
        rows,
        designs: designs.map(({ templateId, config, verificationFields }) => ({ templateId, config, verificationFields })),
        organizationId: orgId,
        batchName: batchName || `Batch ${new Date().toLocaleDateString("en-GB")}`,
        validUntil: validUntil ? `${validUntil}T23:59:59+05:30` : undefined,
      });
      setIssuedBatchId(batchId);
      setStep("complete");
      if (workspaceUnnamed) {
        const { error } = await supabase.from("organizations").update({ name: issuerName }).eq("id", orgId);
        if (!error) setWorkspaceUnnamed(false);
      }
      await usage.refetch();
    } catch (error) {
      // The name on the certificate can put the free allowance on hold for a check, so ask with that name.
      // Not waited for: with no connection it would hold back the message below.
      void loadCertificateUsage(orgId, issuerName).catch(() => null).then(() => usage.refetch());
      const description = errorMessage(error, "Try again or choose another template.");
      setIssueError(description);
      toast({ title: "Could not issue these certificates", description, variant: "destructive" });
      setStep("configure");
    }
  };

  const downloadSingleCertificate = async (cert: CertificateRecord) => {
    try {
      await saveCertificatePdf(cert);
    } catch {
      toast({ title: "Could not make the PDF", description: "Check your connection and try again.", variant: "destructive" });
    }
  };

  async function refreshCredits() {
    const { isError } = await usage.refetch();
    setIssueError(isError ? "Could not refresh your balance. Try again." : "");
  }

  const stage = stages[step];
  const count = csvRows.length;
  const lowCredits = !hasPendingSubmission && creditBalance !== null && creditBalance < count;
  const use = usage.data && !hasPendingSubmission ? creditUse(usage.data, count) : undefined;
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
          {csvHeaders.filter((header) => id === "design-column" ? header !== nameColumn && header !== emailColumn && header !== phoneColumn : header !== designColumn)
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
        {creditBalance !== null && <Button variant="outline" size="sm" asChild><Link to="/billing">{creditBalance.toLocaleString("en-IN")} left</Link></Button>}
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
          <DesignGroupPicker group={designGroup} onGroup={setDesignGroup} />
          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="sr-only">Built-in designs</legend>
            {designGroups.find(({ id }) => id === designGroup)!.designs.filter((design) => !templates.some(({ id }) => id === presetIds[design.id])).map((design) => (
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
                      {key === "recipient_name" && <NameSuggestion name={entry[key] ?? ""} onUse={(name) => setEntry((previous) => ({ ...previous, recipient_name: name }))} />}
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
                        {columnSelect("name-column", "Column with recipient names", nameColumn, (column) => { setMappedNameColumn(column); setLeftOut(new Set()); setKeepRepeats(false); }, true)}
                        {columnSelect("email-column", "Email column (optional)", emailColumn, (column) => { setMappedEmailColumn(column); setLeftOut(new Set()); setKeepRepeats(false); })}
                        {certificateWhatsAppEnabled && columnSelect("phone-column", "Mobile number column (optional)", phoneColumn, setMappedPhoneColumn)}
                        {columnSelect("design-column", "Design column (optional)", designColumn, (column) => {
                          setMappedDesignColumn(column);
                          setDesignAssignments(new Map());
                          setColumnOverrides({});
                        })}
                      </fieldset>
                      {nameColumn && (
                        <NameListSuggestion key={`${spreadsheet.filename} ${nameColumn}`} names={csvRows.map((row) => row[nameColumn]?.trim() ?? "")}
                          onUse={(changes) => setSpreadsheet({ ...spreadsheet, rows: spreadsheet.rows.map((row) => {
                            const name = changes.get(row[nameColumn]?.trim() ?? "");
                            return name ? { ...row, [nameColumn]: name } : row;
                          }) })} />
                      )}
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
                  {features.extra_pages && usage.data && (
                    <ExtraPages pages={pageDrafts} onChange={setPageDrafts} headers={pageColumns} rows={csvRows}
                      limit={pageLimit(usage.data.plan)} problems={problemsByPage} />
                  )}
                  {unresolvedRows.length > 0 && (
                    <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                      {listRows(unresolvedRows)} {unresolvedRows.length === 1 ? "has" : "have"} no design. Assign every value and fill any blank design cells.
                    </p>
                  )}
                  {count > MAX_CERTIFICATE_BATCH_SIZE && (
                    <p role="alert" className="text-sm text-destructive">Upload up to {MAX_CERTIFICATE_BATCH_SIZE.toLocaleString("en-IN")} recipients per batch.</p>
                  )}
                  {blankRows.length > 0 && (
                    <div role="alert" className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                      <p>{listRows(blankRows)} {blankRows.length === 1 ? "has" : "have"} no recipient name. Fill in the names and upload the file again, or leave {blankRows.length === 1 ? "it" : "them"} out.</p>
                      {blankRows.length < csvRows.length && (
                        <Button id="leave-out-rows" type="button" variant="outline" size="sm" onClick={() => setLeftOut(new Set([...leftOut, ...blankRows]))}>
                          Leave out {amount(blankRows.length, "row")}
                        </Button>
                      )}
                    </div>
                  )}
                  {!blankRows.length && undecidedRepeats.length > 0 && (
                    <div role="alert" className="space-y-2 rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm">
                      <p>{listRows(repeats)} {repeats.length === 1 ? "repeats" : "repeat"} someone already in this file{emailColumn ? ", with the same name and email" : ""}.</p>
                      <div className="flex flex-wrap gap-2">
                        <Button id="leave-out-rows" type="button" variant="outline" size="sm" onClick={() => setLeftOut(new Set([...leftOut, ...repeats]))}>
                          Leave out {amount(repeats.length, "repeat")}
                        </Button>
                        <Button type="button" variant="ghost" size="sm" onClick={() => setKeepRepeats(true)}>Issue every row</Button>
                      </div>
                    </div>
                  )}
                  {leftOut.size > 0 && (
                    <p role="status" className="text-sm text-muted-foreground">
                      {listRows([...leftOut].sort((a, b) => a - b))} {leftOut.size === 1 ? "is" : "are"} left out. {amount(count, "certificate")} will be made.{" "}
                      <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => setLeftOut(new Set())}>Undo</Button>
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
          {!fits && <p role="alert" className="rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm">Could not check whether every name fits. Look at your longest names before you issue.</p>}
          {tooLong.length > 0 && (
            <div role="alert" className="space-y-2 break-words rounded-lg border border-warning/30 bg-warning-soft p-4 text-sm">
              <p className="font-bold">{tooLong.some(({ state }) => state === "over") ? "Some text does not fit this design" : "Some text will print very small"}</p>
              <ul className="list-disc space-y-1 pl-5">
                {tooLong.map(({ key, label, value, state, fontSize, rows, design }) => (
                  <li key={`${design} ${key}`}>
                    <span className="font-semibold">{label}{designMappings.length > 1 && ` (${design})`}:</span>{" "}
                    “{value}” {state === "over" ? "runs out of its space or over something else on the certificate." : `shrinks to ${Math.floor(fontSize)} pt. Below ${READABLE_SIZE} pt is hard to read.`}
                    {!isSingle && ` ${listRows(rows.map((row) => numbers[row]))}${rows.length > 1 ? " have this problem." : "."}`}
                  </li>
                ))}
              </ul>
              <p>Shorten the text, or choose a design with more room. Your text is never shortened for you. You can still issue, and it will print exactly as the preview shows.</p>
            </div>
          )}
          <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_16rem] xl:grid-cols-[minmax(0,1fr)_20rem]">
            <figure className="workspace-panel min-w-0 overflow-hidden">
              <figcaption className="space-y-2 break-words px-4 py-3 text-sm font-semibold">
                {designMappings.length > 1 && (
                  <div className="grid gap-1">
                    <Label htmlFor="review-design">Preview by design</Label>
                    <select id="review-design" className="w-fit max-w-full rounded-lg border border-input bg-card px-2 py-1"
                      value={previewDesign.id} onChange={(event) => { setReviewDesignId(event.target.value); setReviewField(""); }}>
                      {designMappings.map(({ id, template }) => <option key={id} value={id}>{template.name} · {groups.get(id)?.count}</option>)}
                    </select>
                  </div>
                )}
                {count > 1 && new Set(previewFits.map(({ row }) => row)).size > 1 && (
                  <div className="grid gap-1">
                    <Label htmlFor="review-field">Preview the longest</Label>
                    <select id="review-field" className="w-fit max-w-full rounded-lg border border-input bg-card px-2 py-1"
                      value={previewFit?.key} onChange={(event) => setReviewField(event.target.value)}>
                      {previewFits.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
                    </select>
                  </div>
                )}
                <span>{summary.recipientName}{count > 1 && (previewFit ? ` · Longest ${previewFit.label.toLowerCase()} in this list` : " · Sample recipient")}</span>
              </figcaption>
              <div className="bg-muted p-3 sm:p-5">
                <div className="overflow-hidden rounded-sm shadow-md">
                  <CertificatePreview template={previewDesign.template} fields={previewDesign.visibleFields} recipientData={summary.recipientData}
                    recipientName={summary.recipientName} orgName={orgName} orgColor={orgColor}
                    certificateId="QRT-2026-PREVIEW" qrDataUrl={sampleQr} showQertiva={usage.data && !hasGrowthPlan(usage.data)} />
                </div>
              </div>
            </figure>
            <div className="workspace-panel space-y-4 p-4 sm:p-5">
              <h3 className="font-extrabold">Issuance summary</h3>
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between gap-2"><dt>Recipients</dt><dd className="font-bold">{count.toLocaleString("en-IN")}</dd></div>
                {designMappings.length > 1 && <div className="flex justify-between gap-2"><dt>Designs</dt><dd className="font-bold">{designMappings.length}</dd></div>}
                {validUntil && <div className="flex justify-between gap-2"><dt>Valid until</dt><dd className="font-bold">{longDate(validUntil)}</dd></div>}
                <div className="flex justify-between gap-2 text-muted-foreground"><dt>Free certificates left</dt><dd>{usage.data?.free_left.toLocaleString("en-IN") ?? "—"}</dd></div>
                <div className="flex justify-between gap-2 text-muted-foreground"><dt>Bought credits left</dt><dd>{usage.data?.paid_left.toLocaleString("en-IN") ?? "—"}</dd></div>
              </dl>
              {use && !lowCredits && (
                <p className="text-sm">
                  This uses {[use.free && amount(use.free, "free certificate"), use.paid && amount(use.paid, "bought credit")].filter(Boolean).join(" and ")}.
                  {" "}You will have {use.freeAfter.toLocaleString("en-IN")} free and {use.paidAfter.toLocaleString("en-IN")} bought left.
                </p>
              )}
              {usage.data && <UsageNotice usage={usage.data} />}
              {lowCredits && (
                <div className="space-y-2 border-t pt-3 text-sm">
                  <p role="status">
                    {creditBalance
                      ? `You can issue ${creditBalance.toLocaleString("en-IN")} of these ${count.toLocaleString("en-IN")} now. Buy more credits for the rest, or upload a shorter list.`
                      : "Buy credits to issue these certificates."}
                    {usage.data?.state === "open" && " Everyone at your organisation shares the same free certificates."}
                    {usage.data?.resets_at && ` They start again on ${longDate(usage.data.resets_at)}.`}
                  </p>
                  <Button asChild variant="outline" className="w-full"><Link to="/billing" target="_blank" rel="noopener">Get more credits</Link></Button>
                  <Button variant="ghost" className="w-full" disabled={usage.isFetching} onClick={() => void refreshCredits()}>Refresh balance</Button>
                </div>
              )}
              <div className="space-y-2 border-t pt-4">
                <Label htmlFor="issue-org">Organisation name</Label>
                <Input id="issue-org" value={orgName} aria-invalid={orgNameError} aria-describedby="issue-org-help"
                  onChange={(event) => { setOrgName(event.target.value); setOrgNameError(false); }} />
                <p id="issue-org-help" className={cn("text-xs", orgNameError ? "text-destructive" : "text-muted-foreground")}>
                  {orgNameError ? "Enter your organisation name." : "Shown on the certificate and when someone verifies it."}
                </p>
              </div>
              <Button className="w-full" onClick={() => void handleGenerate()} disabled={generating || lowCredits}>
                <FileText /> {count === 1 ? "Issue certificate" : `Issue ${count.toLocaleString("en-IN")} certificates`}
              </Button>
              {issueError && <p role="alert" className="text-sm text-destructive">{issueError}</p>}
            </div>
          </div>

          {previewDesign.pages.length > 0 && (
            <PagesPreview key={previewDesign.id} config={batchConfig(previewDesign, sanitizeText(orgName).trim())} data={summary} />
          )}

          <details className="workspace-panel p-4">
            <summary className="cursor-pointer text-sm font-bold">{isSingle ? "Dates" : "Dates and batch name"}</summary>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {!isSingle && (
                <div className="space-y-2"><Label htmlFor="batch-name">Batch name</Label><Input id="batch-name" value={batchName}
                  placeholder="e.g. Spring cohort" onChange={(event) => setBatchName(event.target.value)} /></div>
              )}
              <div className="space-y-2"><Label htmlFor="issue-date">Issue date</Label><Input type="date" id="issue-date" value={format(issueDate, "yyyy-MM-dd")}
                onChange={(event) => { if (event.target.value && !Number.isNaN(parseISO(event.target.value).getTime())) setIssueDate(parseISO(event.target.value)); }} /></div>
              <div className="space-y-2"><Label htmlFor="valid-until">Valid until (optional)</Label><Input type="date" id="valid-until" value={validUntil}
                min={format(new Date(), "yyyy-MM-dd")} aria-describedby="valid-until-help" onChange={(event) => setValidUntil(event.target.value)} />
                <p id="valid-until-help" className="text-xs text-muted-foreground">Leave this empty and the certificate stays valid for life. After an end date, the QR code still opens the record and says its validity has ended.</p></div>
            </div>
          </details>

          <details className="workspace-panel p-4">
            <summary className="cursor-pointer text-sm font-bold">Public QR details</summary>
            <p className="mt-3 text-sm text-muted-foreground">Verification shows the recipient name, issuer, issue date, and status. Select extra details only if they can be public.{previewDesign.pages.length > 0 && " It also names the extra pages. Marks and remarks stay private unless you select them here."}</p>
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
          <h2 ref={heading} tabIndex={-1} className="text-2xl font-extrabold">{step === "preparing" ? "Checking the design" : "Issuing certificates"}</h2>
          <p className="text-sm text-muted-foreground">{step === "preparing" ? "Loading the artwork on this device…" : "Saving the records and creating the codes…"}</p>
        </div>
      )}

      {step === "complete" && (
        <section className="workspace-panel space-y-5 p-5 text-center sm:p-10" aria-labelledby="download-heading">
          <span className="mx-auto grid size-14 place-items-center rounded-full bg-secondary text-primary"><CheckCircle className="size-7" /></span>
          <div>
            <h2 id="download-heading" ref={heading} tabIndex={-1} className="text-3xl font-extrabold tracking-tight">
              {isSingle ? "Certificate issued" : `${count.toLocaleString("en-IN")} ${count === 1 ? "certificate" : "certificates"} issued`}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">Your device makes the PDFs when you download them. Keep this page open until the download finishes. You can download again any time from your dashboard.</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            {isSingle && <Button disabled={!issued.data?.length} onClick={() => void downloadSingleCertificate(issued.data![0])}><Download /> Download PDF</Button>}
            {!isSingle && issuedBatchId && <BatchZipButton batchId={issuedBatchId} name={batchName || "Certificates"} total={count} label="Download ZIP" />}
            <Button variant="outline" asChild><Link to="/dashboard">Back to workspace</Link></Button>
          </div>
          {usage.data && usagePrompt(usage.data) && <div className="mx-auto max-w-xl text-left"><UsageMeter usage={usage.data} /></div>}
          {certificateEmailEnabled && !isSingle && emailColumn && issuedBatchId && <div className="mx-auto max-w-2xl"><BatchEmails batchId={issuedBatchId} canSend /></div>}
          {certificateWhatsAppEnabled && phoneColumn && issuedBatchId && <div className="mx-auto max-w-2xl"><BatchWhatsApp batchId={issuedBatchId} canSend /></div>}
          {features.feedback && orgId && <FeedbackCard organizationId={orgId} />}
          {issued.isError && <p role="alert" className="text-sm text-destructive">The certificates are issued, but the list could not load.{" "}
            <Button variant="outline" size="sm" onClick={() => void issued.refetch()}>Try again</Button></p>}
          {!isSingle && issued.data && (
            <ul aria-label="Issued certificates" className="mx-auto max-h-72 max-w-2xl divide-y overflow-auto rounded-xl border text-left">
              {issued.data.map((cert) => (
                <li key={cert.serial_number} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div className="min-w-0"><p className="break-words font-semibold">{cert.recipient_name}</p><p className="break-all text-xs text-muted-foreground">{cert.serial_number}</p></div>
                  <Button variant="outline" size="sm" aria-label={`Download PDF for ${cert.recipient_name}`} onClick={() => void downloadSingleCertificate(cert)}><Download /> PDF</Button>
                </li>
              ))}
              {count > 100 && (
                <li className="p-3 text-center text-xs text-muted-foreground">Showing the first 100 of {count.toLocaleString("en-IN")}. Download the ZIP for the rest.</li>
              )}
            </ul>
          )}
        </section>
      )}
    </div>
  );
};

export default GenerateCertificates;
