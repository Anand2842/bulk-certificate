import { useState, useRef, useEffect, useLayoutEffect, useCallback } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ShieldCheck,
  ArrowLeft,
  Upload,
  Eye,
  Layers3,
  LayoutTemplate,
  SlidersHorizontal,
  Image,
  PenTool,
  Stamp,
  Plus,
  Trash2,
  Save,
  Type,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import CertificatePreview, { type PreviewField } from "@/components/CertificatePreview";
import { TemplateStart } from "@/components/TemplateStart";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { CERTIFICATE_FONT_FAMILY, LINE_HEIGHT_RATIO, getTextAnchorTransform, getTextAnchorTop, normalizeVerticalAlign, resolveFieldValue } from "@/lib/certificate-layout";
import { certificateDesigns, designSettings, type CertificateDesign } from "@/lib/certificate-designs";
import { resolveWorkspace } from "@/lib/workspace";
import { cn } from "@/lib/utils";

interface FieldItem {
  id: string;
  fieldKey: string;
  label: string;
  xPosition: number;
  yPosition: number;
  fontSize: number;
  fontColor: string;
  fontWeight: string;
  textAlign: string;
  verticalAlign: "top" | "middle" | "bottom" | "baseline";
  maxWidth: number | null;
  /** true → user manually set the fieldKey; do not auto-derive from label */
  keyLocked?: boolean;
}

/** Slugify a label into a safe, unique field_key */
const slugifyKey = (s: string): string =>
  (s || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "field";

interface AssetPosition {
  x: number;
  y: number;
}

interface AssetSize {
  width: number;
  height: number;
}

const DEFAULT_FIELDS: Omit<FieldItem, "id">[] = [
  { fieldKey: "recipient_name", label: "Recipient Name", xPosition: 50, yPosition: 45, fontSize: 28, fontColor: "#1a1a2e", fontWeight: "bold", textAlign: "center", verticalAlign: "middle", maxWidth: 600 },
  { fieldKey: "course", label: "Course Name", xPosition: 50, yPosition: 58, fontSize: 16, fontColor: "#444444", fontWeight: "normal", textAlign: "center", verticalAlign: "middle", maxWidth: 500 },
  { fieldKey: "date", label: "Date", xPosition: 50, yPosition: 70, fontSize: 14, fontColor: "#666666", fontWeight: "normal", textAlign: "center", verticalAlign: "middle", maxWidth: 300 },
];

const SAMPLE_VALUES: Record<string, string> = {
  name: "Avery Patel",
  full_name: "Avery Patel",
  student_name: "Avery Patel",
  father_name: "Rohan Patel",
  parent_name: "Rohan Patel",
  roll_no: "00124",
  roll_number: "00124",
  reg_no: "REG-00124",
  registration_no: "REG-00124",
  session: "2025–2026",
  college: "Example College",
  course: "Foundations of Design",
  grade: "A",
  company: "Example Training Institute",
  organization: "Example Training Institute",
  start_date: "12 May 2026",
  end_date: "14 May 2026",
  date: "14 May 2026",
};

function fromSavedField(field: PreviewField): FieldItem {
  return {
    id: field.id,
    fieldKey: field.field_key,
    label: field.label,
    xPosition: Number(field.x_position),
    yPosition: Number(field.y_position),
    fontSize: field.font_size,
    fontColor: field.font_color,
    fontWeight: field.font_weight || "normal",
    textAlign: field.text_align,
    verticalAlign: normalizeVerticalAlign(field.vertical_align),
    maxWidth: field.max_width,
    keyLocked: true,
  };
}

const toPreviewField = (field: FieldItem): PreviewField => ({
  id: field.id,
  field_key: field.fieldKey,
  label: field.label,
  x_position: field.xPosition,
  y_position: field.yPosition,
  font_size: field.fontSize,
  font_color: field.fontColor,
  font_weight: field.fontWeight,
  text_align: field.textAlign,
  vertical_align: field.verticalAlign,
  max_width: field.maxWidth,
});

const elementLabels = {
  logo: "Logo",
  signature: "Signature",
  seal: "Seal or stamp",
  qrCode: "QR code",
  certId: "Certificate ID",
  orgName: "Issuer name",
};

type ElementKind = keyof typeof elementLabels;
type ImageKind = "background" | "logo" | "signature" | "seal";
type EditorPanel = "fields" | "design" | "properties";

const TemplateBuilder = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { id: editId } = useParams<{ id: string }>();
  const isEditMode = !!editId;
  const canvasRef = useRef<HTMLDivElement>(null);
  const [started, setStarted] = useState(false);
  const [draftDesign, setDraftDesign] = useState<CertificateDesign>();
  const [previewing, setPreviewing] = useState(false);
  const [uploading, setUploading] = useState<ImageKind | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [nameError, setNameError] = useState("");
  const [workspaceLoading, setWorkspaceLoading] = useState(!isEditMode);
  const [workspaceError, setWorkspaceError] = useState("");
  const [workspaceAttempt, setWorkspaceAttempt] = useState(0);
  const editorOpen = isEditMode || started;

  const [templateName, setTemplateName] = useState("My Certificate Template");
  const [backgroundUrl, setBackgroundUrl] = useState<string | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [signatureUrl, setSignatureUrl] = useState<string | null>(null);
  const [sealUrl, setSealUrl] = useState<string | null>(null);

  const [logoPos, setLogoPos] = useState<AssetPosition>({ x: 50, y: 5 });
  const [signaturePos, setSignaturePos] = useState<AssetPosition>({ x: 25, y: 85 });
  const [sealPos, setSealPos] = useState<AssetPosition>({ x: 80, y: 82 });

  const [logoSize, setLogoSize] = useState<AssetSize>({ width: 0, height: 50 });
  const [signatureSize, setSignatureSize] = useState<AssetSize>({ width: 0, height: 40 });
  const [sealSize, setSealSize] = useState<AssetSize>({ width: 0, height: 60 });

  const [showQrCode, setShowQrCode] = useState(true);
  const [showCertificateId, setShowCertificateId] = useState(true);
  const [showOrgName, setShowOrgName] = useState(true);
  const [qrCodePos, setQrCodePos] = useState<AssetPosition>({ x: 90, y: 90 });
  const [certIdPos, setCertIdPos] = useState<AssetPosition>({ x: 50, y: 90 });
  const [orgNamePos, setOrgNamePos] = useState<AssetPosition>({ x: 10, y: 90 });

  const [fields, setFields] = useState<FieldItem[]>(
    DEFAULT_FIELDS.map((f, i) => ({ ...f, id: `field-${i}` }))
  );
  const [dragging, setDragging] = useState<string | null>(null);
  const [selectedField, setSelectedField] = useState<string | null>(null);
  const [selectedAsset, setSelectedAsset] = useState<ElementKind | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(isEditMode);
  const [loadFailed, setLoadFailed] = useState(false);
  const [mobilePanel, setMobilePanel] = useState<EditorPanel | null>(null);
  const [toolPanel, setToolPanel] = useState<"fields" | "design">("fields");
  const [desktop, setDesktop] = useState(() => window.matchMedia("(min-width: 1024px)").matches);
  const panelTrigger = useRef<HTMLButtonElement>(null);
  const sheetTitle = useRef<HTMLHeadingElement>(null);
  const savedSnapshot = useRef<string | null>(null);
  const issuerEdited = useRef({ name: false, logo: false });
  const [orgId, setOrgId] = useState<string | null>(null);
  const [orgName, setOrgName] = useState<string>("");
  const [orgLogoUrl, setOrgLogoUrl] = useState<string | null>(null);
  const editorTitle = useRef<HTMLHeadingElement>(null);
  const templateTitleInput = useRef<HTMLInputElement>(null);

  const CANVAS_WIDTH = 842;
  const CANVAS_HEIGHT = 595;
  const [canvasScale, setCanvasScale] = useState(1);
  const containerRef = useRef<HTMLDivElement>(null);

  // Auto-scale canvas to fit container using ResizeObserver
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateScale = () => {
      const { clientWidth, clientHeight } = el;
      const pad = clientWidth < 500 ? 28 : 56;
      const scaleX = (clientWidth - pad) / CANVAS_WIDTH;
      const scaleY = (clientHeight - pad) / CANVAS_HEIGHT;
      setCanvasScale(Math.max(0.1, Math.min(1, scaleX, scaleY)));
    };
    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(el);
    return () => ro.disconnect();
  }, [editorOpen, desktop]);

  useEffect(() => {
    if (!user || isEditMode) return;
    let active = true;
    setWorkspaceLoading(true);
    setWorkspaceError("");
    async function prepareWorkspace(userId: string) {
      try {
        const org = await resolveWorkspace(userId);
        const { data } = await supabase.from("organizations").select("logo_url").eq("id", org.id).maybeSingle();
        if (!active) return;
        setOrgId(org.id);
        setOrgName(org.name);
        setOrgLogoUrl(data?.logo_url ?? null);
      } catch {
        if (active) setWorkspaceError("Could not load your workspace. Try again to save or upload.");
      } finally {
        if (active) setWorkspaceLoading(false);
      }
    }
    void prepareWorkspace(user.id);
    return () => { active = false; };
  }, [user?.id, isEditMode, workspaceAttempt]);

  useEffect(() => {
    if (started && !isEditMode) editorTitle.current?.focus();
  }, [isEditMode, started]);

  // Load existing template for edit mode
  useEffect(() => {
    if (!editId || !user) return;
    let active = true;
    const loadTemplate = async () => {
      setLoading(true);
      setLoadFailed(false);
      savedSnapshot.current = null;
      try {
        const [tmplRes, fieldsRes] = await Promise.all([
          supabase.from("templates").select("*").eq("id", editId).single(),
          supabase.from("template_fields").select("*").eq("template_id", editId).order("sort_order"),
        ]);
        if (!active) return;
        const t = tmplRes.data;
        if (!t) { toast({ title: "Template not found", variant: "destructive" }); navigate("/dashboard"); return; }
        if (fieldsRes.error) throw fieldsRes.error;
        const { data: issuer } = await supabase.from("organizations")
          .select("name, logo_url").eq("id", t.organization_id).maybeSingle();
        if (!active) return;
        setOrgId(t.organization_id);
        setOrgName(issuer?.name ?? "");
        setOrgLogoUrl(issuer?.logo_url ?? null);
        setTemplateName(t.name);
        setBackgroundUrl(t.background_url);
        setLogoUrl(t.logo_url);
        setSignatureUrl(t.signature_url);
        setSealUrl(t.seal_url);
        setLogoPos({ x: Number(t.logo_x), y: Number(t.logo_y) });
        setSignaturePos({ x: Number(t.signature_x), y: Number(t.signature_y) });
        setSealPos({ x: Number(t.seal_x), y: Number(t.seal_y) });
        setLogoSize({ width: t.logo_width ?? 0, height: t.logo_height ?? 50 });
        setSignatureSize({ width: t.signature_width ?? 0, height: t.signature_height ?? 40 });
        setSealSize({ width: t.seal_width ?? 0, height: t.seal_height ?? 60 });
        setShowQrCode(t.show_qr_code !== false);
        setShowCertificateId(t.show_certificate_id !== false);
        setShowOrgName(t.show_org_name !== false);
        setQrCodePos({ x: Number(t.qr_code_x ?? 90), y: Number(t.qr_code_y ?? 90) });
        setCertIdPos({ x: Number(t.cert_id_x ?? 50), y: Number(t.cert_id_y ?? 90) });
        setOrgNamePos({ x: Number(t.org_name_x ?? 10), y: Number(t.org_name_y ?? 90) });

        const loadedFields = fieldsRes.data.map(fromSavedField);
        setFields(loadedFields.length ? loadedFields : DEFAULT_FIELDS.map((field) => ({ ...field, id: field.fieldKey })));
        setSelectedField(null);
        setSelectedAsset(null);
      } catch (err: any) {
        if (!active) return;
        setLoadFailed(true);
        toast({ title: "Failed to load template", description: err.message, variant: "destructive" });
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadTemplate();
    return () => { active = false; };
  }, [editId, user?.id, navigate]);

  function selectField(id: string) {
    setSelectedField(id);
    setSelectedAsset(null);
  }

  function selectElement(kind: ElementKind) {
    setSelectedAsset(kind);
    setSelectedField(null);
  }

  function startDesign(design?: CertificateDesign, artwork?: string) {
    const firstField = { ...DEFAULT_FIELDS[0], id: "recipient-name", label: "Recipient name", yPosition: 50 };
    const nextFields = design ? design.fields.map(fromSavedField) : [firstField];
    setFields(nextFields);
    if (design) {
      setQrCodePos({ x: designSettings.qr_code_x, y: designSettings.qr_code_y });
      setCertIdPos({ x: designSettings.cert_id_x, y: designSettings.cert_id_y });
      setOrgNamePos({ x: designSettings.org_name_x, y: designSettings.org_name_y });
    } else {
      setOrgNamePos({ x: 50, y: 85 });
    }
    setDraftDesign(design);
    setTemplateName(design?.name ?? "Untitled template");
    setBackgroundUrl(artwork ?? design?.artwork ?? null);
    setNameError("");
    setUploadError("");
    selectField(nextFields[0].id);
    setStarted(true);
  }

  async function handleImageUpload(file: File, type: ImageKind, startWithUpload = false) {
    if (uploading) return;
    setUploadError("");
    if (!orgId) {
      setUploadError("Your workspace is unavailable. Try again before uploading.");
      return;
    }
    if (file.type && !file.type.startsWith("image/")) {
      setUploadError("Choose an image file, such as PNG or JPEG.");
      return;
    }

    setUploading(type);
    try {
      const ext = file.name.split(".").pop()?.replace(/[^a-z0-9]/gi, "") || "image";
      const path = `${orgId}/${type}-${crypto.randomUUID()}.${ext}`;
      const bucket = supabase.storage.from("certificate-templates");
      const { error } = await bucket.upload(path, file);
      if (error) throw error;
      const url = bucket.getPublicUrl(path).data.publicUrl;

      if (startWithUpload) {
        startDesign(undefined, url);
        return;
      }

      const setImage = { background: setBackgroundUrl, logo: setLogoUrl, signature: setSignatureUrl, seal: setSealUrl };
      setImage[type](url);
    } catch {
      setUploadError("Could not upload this image. Please try again.");
    } finally {
      setUploading(null);
    }
  }

  const handlePointerDown = (target: string, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(target);
    if (Object.prototype.hasOwnProperty.call(elementLabels, target)) selectElement(target as ElementKind);
    else selectField(target);
  };

  const getCanvasPercent = useCallback((clientX: number, clientY: number) => {
    if (!canvasRef.current) return { x: 50, y: 50 };
    const rect = canvasRef.current.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * 100;
    const y = ((clientY - rect.top) / rect.height) * 100;
    return {
      x: Math.max(0, Math.min(100, x)),
      y: Math.max(0, Math.min(100, y)),
    };
  }, []);

  const applyDrag = useCallback((clientX: number, clientY: number) => {
    if (!dragging) return;
    const { x: clampX, y: clampY } = getCanvasPercent(clientX, clientY);
    if (dragging === "logo") {
      setLogoPos({ x: clampX, y: clampY });
    } else if (dragging === "signature") {
      setSignaturePos({ x: clampX, y: clampY });
    } else if (dragging === "seal") {
      setSealPos({ x: clampX, y: clampY });
    } else if (dragging === "qrCode") {
      setQrCodePos({ x: clampX, y: clampY });
    } else if (dragging === "certId") {
      setCertIdPos({ x: clampX, y: clampY });
    } else if (dragging === "orgName") {
      setOrgNamePos({ x: clampX, y: clampY });
    } else {
      setFields((prev) =>
        prev.map((f) =>
          f.id === dragging ? { ...f, xPosition: clampX, yPosition: clampY } : f
        )
      );
    }
  }, [dragging, getCanvasPercent]);

  const handlePointerMove = useCallback((e: PointerEvent) => {
    if (!dragging) return;
    e.preventDefault();
    applyDrag(e.clientX, e.clientY);
  }, [dragging, applyDrag]);

  const handlePointerUp = useCallback(() => {
    setDragging(null);
  }, []);

  useEffect(() => {
    if (dragging) {
      window.addEventListener("pointermove", handlePointerMove);
      window.addEventListener("pointerup", handlePointerUp);
      window.addEventListener("pointercancel", handlePointerUp);
      return () => {
        window.removeEventListener("pointermove", handlePointerMove);
        window.removeEventListener("pointerup", handlePointerUp);
        window.removeEventListener("pointercancel", handlePointerUp);
      };
    }
  }, [dragging, handlePointerMove, handlePointerUp]);

  const addField = () => {
    let next = fields.length + 1;
    while (fields.some((field) => field.fieldKey === `field_${next}`)) next++;
    const newField: FieldItem = {
      id: crypto.randomUUID(),
      fieldKey: `field_${next}`,
      label: `Field ${next}`,
      xPosition: 50,
      yPosition: 50,
      fontSize: 16,
      fontColor: "#333333",
      fontWeight: "normal",
      textAlign: "center",
      verticalAlign: "middle",
      maxWidth: null,
      // Newly-added fields → auto-derive fieldKey from label until user manually edits it
      keyLocked: false,
    };
    setFields([...fields, newField]);
    selectField(newField.id);
  };

  const removeField = (id: string) => {
    setFields(fields.filter((f) => f.id !== id));
    if (selectedField === id) setSelectedField(null);
  };

  const updateField = (id: string, updates: Partial<FieldItem>) => {
    setFields((prev) =>
      prev.map((f) => {
        if (f.id !== id) return f;
        const next: FieldItem = { ...f, ...updates };
        // Auto-sync fieldKey from label (unless recipient_name or user has locked the key)
        if (
          updates.label !== undefined &&
          !f.keyLocked &&
          f.fieldKey !== "recipient_name" &&
          updates.fieldKey === undefined
        ) {
          const base = slugifyKey(updates.label);
          let candidate = base;
          let n = 2;
          while (prev.some((o) => o.id !== id && o.fieldKey === candidate)) {
            candidate = `${base}_${n++}`;
          }
          next.fieldKey = candidate;
        }
        // If user edits fieldKey directly, lock it so future label edits don't override
        if (updates.fieldKey !== undefined && updates.fieldKey !== f.fieldKey) {
          next.keyLocked = true;
        }
        return next;
      }),
    );
  };

  const handleCanvasPointerDown = (e: React.PointerEvent) => {
    if (e.target === e.currentTarget) {
      setSelectedField(null);
      setSelectedAsset(null);
    }
  };

  const documentSettings = {
    width_px: CANVAS_WIDTH,
    height_px: CANVAS_HEIGHT,
    background_url: backgroundUrl,
    logo_url: logoUrl,
    signature_url: signatureUrl,
    seal_url: sealUrl,
    logo_x: logoPos.x,
    logo_y: logoPos.y,
    signature_x: signaturePos.x,
    signature_y: signaturePos.y,
    seal_x: sealPos.x,
    seal_y: sealPos.y,
    logo_width: logoSize.width,
    logo_height: logoSize.height,
    signature_width: signatureSize.width,
    signature_height: signatureSize.height,
    seal_width: sealSize.width,
    seal_height: sealSize.height,
    show_qr_code: showQrCode,
    show_certificate_id: showCertificateId,
    show_org_name: showOrgName,
    qr_code_x: qrCodePos.x,
    qr_code_y: qrCodePos.y,
    cert_id_x: certIdPos.x,
    cert_id_y: certIdPos.y,
    org_name_x: orgNamePos.x,
    org_name_y: orgNamePos.y,
  };

  const handleSave = async () => {
    if (!user || !orgId || uploading || saving) return;
    if (!templateName.trim()) {
      setNameError("Enter a template name.");
      templateTitleInput.current?.focus();
      return;
    }
    setNameError("");

    // Guard 1: never save an empty template — this is the main cause of the
    // "template we saved is not showing" bug when combined with delete-then-insert.
    if (fields.length === 0) {
      toast({
        title: "Cannot save empty template",
        description: "Add at least one field before saving.",
        variant: "destructive",
      });
      return;
    }

    // Guard 2: reject duplicate field_keys — they cause value cross-contamination
    // on the verification page and in exports.
    const keys = fields.map((f) => f.fieldKey);
    const seen = new Set<string>();
    for (const k of keys) {
      if (!k || !k.trim()) {
        toast({
          title: "Invalid field key",
          description: "Every field needs a non-empty field key.",
          variant: "destructive",
        });
        return;
      }
      if (seen.has(k)) {
        toast({
          title: "Duplicate field key",
          description: `Field key "${k}" is used more than once. Field keys must be unique.`,
          variant: "destructive",
        });
        return;
      }
      seen.add(k);
    }

    setSaving(true);

    const templatePayload = { ...documentSettings, name: templateName.trim() };

    // Snapshot for rollback if the field re-insert fails after we've deleted the old rows
    let oldFieldRows: any[] = [];
    let deletedOldRows = false;

    try {
      const issuer = {
        ...(issuerEdited.current.name && orgName.trim() ? { name: orgName.trim() } : {}),
        ...(issuerEdited.current.logo ? { logo_url: orgLogoUrl } : {}),
      };
      if (Object.keys(issuer).length) {
        const { error } = await supabase.from("organizations").update(issuer).eq("id", orgId);
        if (error) throw error;
      }
      let templateId: string;

      if (isEditMode && editId) {
        // Update existing template
        const { error: tmplErr } = await supabase
          .from("templates")
          .update(templatePayload)
          .eq("id", editId);
        if (tmplErr) throw tmplErr;
        templateId = editId;

        // Snapshot current field rows BEFORE deleting, so we can restore them
        // if the subsequent insert fails (network / RLS / validation errors).
        const { data: oldData, error: oldErr } = await supabase
          .from("template_fields")
          .select("*")
          .eq("template_id", editId);
        if (oldErr) throw oldErr;
        oldFieldRows = oldData || [];

        const { error: delErr } = await supabase
          .from("template_fields")
          .delete()
          .eq("template_id", editId);
        if (delErr) throw delErr;
        deletedOldRows = true;
      } else {
        // Create new template
        const { data: template, error: tmplErr } = await supabase
          .from("templates")
          .insert({ ...templatePayload, organization_id: orgId, created_by: user.id })
          .select("id")
          .single();
        if (tmplErr) throw tmplErr;
        templateId = template.id;
      }

      const fieldRows = fields.map((field, index) => {
        const { id: _editorId, ...row } = toPreviewField(field);
        return { ...row, template_id: templateId, sort_order: index };
      });

      const { error: fieldsErr } = await supabase.from("template_fields").insert(fieldRows);
      if (fieldsErr) {
        // Rollback: template must not be left field-less.
        if (deletedOldRows && oldFieldRows.length > 0) {
          const restoreRows = oldFieldRows.map(({ id: _drop, ...rest }: any) => rest);
          const { error: restoreErr } = await supabase.from("template_fields").insert(restoreRows);
          if (restoreErr) {
            console.error("CRITICAL: rollback failed, template has no fields", restoreErr);
            toast({
              title: "Save failed — please contact support",
              description: `Fields could not be saved AND the old fields could not be restored. Template id: ${templateId}. Do not close this tab.`,
              variant: "destructive",
            });
            setSaving(false);
            return; // keep editor open with in-memory fields intact
          }
        }
        throw fieldsErr;
      }

      toast({ title: "Template saved!", description: isEditMode ? "Template updated." : "Template created." });
      navigate(new URLSearchParams(window.location.search).get("from") === "generate"
        ? `/generate?template=${templateId}`
        : isEditMode ? "/dashboard" : "/dashboard?view=templates");
    } catch (error: any) {
      toast({
        title: "Error saving template",
        description:
          (error?.message || "Save failed.") +
          " Your changes are still in the editor — please try again.",
        variant: "destructive",
      });
      // Deliberately do NOT navigate away — user keeps their in-memory work.
    } finally {
      setSaving(false);
    }
  };

  const selectedFieldData = fields.find((field) => field.id === selectedField);
  const snapshot = JSON.stringify({
    templateName, backgroundUrl, logoUrl, signatureUrl, sealUrl, logoPos, signaturePos, sealPos,
    logoSize, signatureSize, sealSize, showQrCode, showCertificateId, showOrgName,
    qrCodePos, certIdPos, orgNamePos, fields, orgName, orgLogoUrl,
  });

  useEffect(() => {
    if (!loading && isEditMode && !loadFailed && savedSnapshot.current === null) savedSnapshot.current = snapshot;
  }, [isEditMode, snapshot, loading, loadFailed]);

  useEffect(() => {
    const width = window.matchMedia("(min-width: 1024px)");
    const resize = () => {
      setDesktop(width.matches);
      if (width.matches) setMobilePanel(null);
    };
    width.addEventListener("change", resize);
    return () => width.removeEventListener("change", resize);
  }, []);

  useEffect(() => {
    if (mobilePanel) sheetTitle.current?.focus();
  }, [mobilePanel]);

  const dirty = !isEditMode || (savedSnapshot.current !== null && snapshot !== savedSnapshot.current);
  const editorDisabled = loading || loadFailed || saving;
  const assetPositions = {
    logo: [logoPos, setLogoPos],
    signature: [signaturePos, setSignaturePos],
    seal: [sealPos, setSealPos],
    qrCode: [qrCodePos, setQrCodePos],
    certId: [certIdPos, setCertIdPos],
    orgName: [orgNamePos, setOrgNamePos],
  } as const;
  const imageSizes = {
    logo: [logoSize, setLogoSize],
    signature: [signatureSize, setSignatureSize],
    seal: [sealSize, setSealSize],
  } as const;
  const example = draftDesign ?? certificateDesigns.find((design) => design.artwork === backgroundUrl);
  const sampleData = { ...SAMPLE_VALUES, ...example?.sampleData };
  const recipientName = example?.sampleName ?? "Avery Patel";
  sampleData.recipient_name = recipientName;
  for (const field of fields) {
    if (!sampleData[field.fieldKey]) sampleData[field.fieldKey] = field.label || "Sample value";
    for (const [, key] of field.label.matchAll(/\{\{([^}]+)\}\}/g)) {
      const fieldKey = key.trim();
      sampleData[fieldKey] ||= sampleData[fieldKey.toLowerCase()] || fieldKey.replace(/_/g, " ");
    }
  }

  function openElement(element: ElementKind) {
    selectElement(element);
    if (!desktop) setMobilePanel("properties");
  }

  const fieldTools = (
    <div className="space-y-4">
      <div>
        <h2 className="font-extrabold tracking-tight">Certificate fields</h2>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Select a field to edit its text style or position.</p>
      </div>
      <div className="space-y-1.5">
        {fields.map((field) => (
          <button key={field.id} type="button" aria-pressed={selectedField === field.id}
            onClick={() => { selectField(field.id); if (!desktop) setMobilePanel("properties"); }}
            className={cn("flex min-h-10 w-full min-w-0 items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-sm font-semibold hover:bg-muted",
              selectedField === field.id ? "border-primary/25 bg-secondary text-primary" : "border-transparent")}>
            <Type className="size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{field.label.trim() || "Unnamed field"}</span>
          </button>
        ))}
        {!fields.length && <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">Add a field to place recipient details on your certificate.</p>}
      </div>
      <Button type="button" variant="secondary" className="w-full justify-start" onClick={() => {
        addField();
        if (!desktop) setMobilePanel("properties");
        else window.requestAnimationFrame(() => document.getElementById("editor-label-template-text")?.focus());
      }}><Plus /> Add field</Button>
    </div>
  );

  const designTools = (
    <div className="space-y-5">
      <section aria-labelledby="template-artwork">
        <h2 id="template-artwork" className="font-extrabold tracking-tight">Artwork</h2>
        <div className="mt-3 grid gap-2">
          {[
            { type: "background", label: "Background", icon: Image, url: backgroundUrl },
            { type: "logo", label: "Logo", icon: ShieldCheck, url: logoUrl },
            { type: "signature", label: "Signature", icon: PenTool, url: signatureUrl },
            { type: "seal", label: "Seal or stamp", icon: Stamp, url: sealUrl },
          ].map(({ type, label, icon: Icon, url }) => (
            <div key={type} className="rounded-xl border bg-card p-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold"><Icon className="size-4 shrink-0 text-primary" />{label}</div>
              {type === "background" && url && <img src={url} alt="" className="mt-2 h-16 w-full rounded-md bg-muted object-contain" />}
              <div className="mt-2 flex flex-wrap gap-1.5">
                <label className={cn("relative inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-xs font-semibold hover:bg-muted focus-within:ring-2 focus-within:ring-ring",
                  (!orgId || uploading) && "cursor-default opacity-60")}>
                  {uploading === type ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
                  {uploading === type ? "Uploading…" : url ? "Replace" : "Upload"}
                  <input type="file" accept="image/*" className="sr-only" disabled={!orgId || uploading !== null}
                    aria-label={`${url ? "Replace" : "Upload"} ${label.toLowerCase()}`}
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = "";
                      if (file) void handleImageUpload(file, type as ImageKind);
                    }} />
                </label>
                {url && type !== "background" && (
                  <Button variant="ghost" className="h-8 px-2 text-xs" aria-label={`Position ${label.toLowerCase()}`}
                    onClick={() => openElement(type as ElementKind)}>Position</Button>
                )}
              </div>
            </div>
          ))}
        </div>
        {uploadError && <p role="alert" className="mt-3 text-sm text-destructive">{uploadError}</p>}
      </section>

      <details className="rounded-xl border bg-card p-3">
        <summary className="cursor-pointer text-sm font-bold">Certificate details</summary>
        <div className="mt-3 space-y-3">
          {([
            ["qrCode", showQrCode, setShowQrCode],
            ["certId", showCertificateId, setShowCertificateId],
            ["orgName", showOrgName, setShowOrgName],
          ] as const).map(([kind, shown, setShown]) => (
            <div key={kind} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 last:border-0 last:pb-0">
              <Label htmlFor={`editor-display-${kind}`} className="text-xs">{elementLabels[kind]}</Label>
              <Switch id={`editor-display-${kind}`} checked={shown} onCheckedChange={(checked) => {
                setShown(checked);
                if (!checked && selectedAsset === kind) setSelectedAsset(null);
              }} />
              {shown && <button type="button" className="basis-full rounded text-left text-xs font-semibold text-primary hover:underline"
                aria-label={`Position ${elementLabels[kind].toLowerCase()}`} onClick={() => openElement(kind)}>Adjust position</button>}
            </div>
          ))}
        </div>
      </details>

      <details className="rounded-xl border bg-card p-3">
        <summary className="cursor-pointer text-sm font-bold">Issuer settings</summary>
        <div className="mt-3 space-y-3">
          <p className="text-xs leading-relaxed text-muted-foreground">These details appear on your workspace’s verification pages.</p>
          <div className="space-y-1.5">
            <Label htmlFor="editor-organization-name" className="text-xs">Issuer name</Label>
            <Input id="editor-organization-name" value={orgName} onChange={(e) => { setOrgName(e.target.value); issuerEdited.current.name = true; }} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="editor-organization-logo" className="text-xs">Issuer logo URL</Label>
            <Input id="editor-organization-logo" type="url" value={orgLogoUrl ?? ""} placeholder="https://example.com/logo.png"
              onChange={(e) => { setOrgLogoUrl(e.target.value || null); issuerEdited.current.logo = true; }} />
          </div>
        </div>
      </details>
    </div>
  );

  const positionInputs = (position: AssetPosition, update: (next: Partial<AssetPosition>) => void) => (
    <div className="grid grid-cols-2 gap-2">
      <div className="space-y-1.5">
        <Label htmlFor="editor-x" className="text-xs">Across (%)</Label>
        <Input id="editor-x" type="number" value={Math.round(position.x)} min={0} max={100}
          onChange={(e) => update({ x: Math.max(0, Math.min(100, Number(e.target.value))) })} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="editor-y" className="text-xs">Down (%)</Label>
        <Input id="editor-y" type="number" value={Math.round(position.y)} min={0} max={100}
          onChange={(e) => update({ y: Math.max(0, Math.min(100, Number(e.target.value))) })} />
      </div>
    </div>
  );

  const properties = selectedFieldData ? (
    <div key={selectedFieldData.id} className="space-y-4">
      <div className="flex items-start justify-between gap-3 border-b pb-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">Selected field</p>
          <h3 className="break-words font-extrabold">{selectedFieldData.label.trim() || "Unnamed field"}</h3>
        </div>
        <Button variant="ghost" size="icon" className="size-8 shrink-0 text-destructive" aria-label="Remove field"
          onClick={() => removeField(selectedFieldData.id)}><Trash2 /></Button>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="editor-label-template-text">Field name</Label>
        <Input id="editor-label-template-text" value={selectedFieldData.label}
          onChange={(event) => updateField(selectedFieldData.id, { label: event.target.value })} />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] gap-2">
        <div className="space-y-1.5">
          <Label htmlFor="editor-font-size">Font size</Label>
          <Input id="editor-font-size" type="number" min={8} max={72} value={selectedFieldData.fontSize}
            onChange={(event) => updateField(selectedFieldData.id, { fontSize: Number(event.target.value) })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="editor-color-hex">Text color</Label>
          <div className="flex gap-1.5">
            <input type="color" aria-label="Choose text color" className="h-10 w-8 shrink-0 cursor-pointer rounded-lg border bg-card"
              value={/^#[0-9a-f]{6}$/i.test(selectedFieldData.fontColor) ? selectedFieldData.fontColor : "#000000"}
              onChange={(event) => updateField(selectedFieldData.id, { fontColor: event.target.value })} />
            <Input id="editor-color-hex" className="min-w-0 px-2" value={selectedFieldData.fontColor}
              onChange={(event) => updateField(selectedFieldData.id, { fontColor: event.target.value })} />
          </div>
        </div>
      </div>
      <div className="space-y-1.5">
        <p className="text-sm font-semibold">Weight</p>
        <div role="group" aria-label="Font weight" className="grid grid-cols-2 gap-1.5">
          {["normal", "bold"].map((weight) => (
            <Button key={weight} variant={selectedFieldData.fontWeight === weight ? "secondary" : "outline"} size="sm"
              aria-pressed={selectedFieldData.fontWeight === weight} className="capitalize"
              onClick={() => updateField(selectedFieldData.id, { fontWeight: weight })}>{weight}</Button>
          ))}
        </div>
      </div>
      <div className="space-y-1.5">
        <p className="text-sm font-semibold">Alignment</p>
        <div role="group" aria-label="Text alignment" className="grid grid-cols-3 gap-1.5">
          {["left", "center", "right"].map((align) => (
            <Button key={align} variant={selectedFieldData.textAlign === align ? "secondary" : "outline"} size="sm"
              className="px-1 capitalize" aria-pressed={selectedFieldData.textAlign === align}
              onClick={() => updateField(selectedFieldData.id, { textAlign: align })}>{align}</Button>
          ))}
        </div>
      </div>
      <details className="rounded-xl border bg-card p-3">
        <summary className="cursor-pointer text-sm font-bold">Advanced field settings</summary>
        <div className="mt-3 space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="editor-field-key" className="text-xs">Spreadsheet key</Label>
            <Input id="editor-field-key" value={selectedFieldData.fieldKey}
              onChange={(event) => updateField(selectedFieldData.id, { fieldKey: event.target.value })} />
            <p className="text-xs leading-relaxed text-muted-foreground">Use {"{{key}}"} in a field name to combine text with a spreadsheet value.</p>
          </div>
          {positionInputs({ x: selectedFieldData.xPosition, y: selectedFieldData.yPosition }, (next) => {
            updateField(selectedFieldData.id, { xPosition: next.x ?? selectedFieldData.xPosition, yPosition: next.y ?? selectedFieldData.yPosition });
          })}
          <div className="space-y-1.5">
            <Label htmlFor="editor-vertical-anchor" className="text-xs">Vertical anchor</Label>
            <select id="editor-vertical-anchor" className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm capitalize"
              value={selectedFieldData.verticalAlign} onChange={(event) => updateField(selectedFieldData.id, { verticalAlign: normalizeVerticalAlign(event.target.value) })}>
              {["top", "middle", "bottom", "baseline"].map((anchor) => <option key={anchor}>{anchor}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="editor-max-width" className="text-xs">Maximum width (px)</Label>
            <Input id="editor-max-width" type="number" min={1} value={selectedFieldData.maxWidth ?? ""} placeholder="Auto"
              onChange={(event) => updateField(selectedFieldData.id, { maxWidth: event.target.value ? Number(event.target.value) : null })} />
          </div>
        </div>
      </details>
    </div>
  ) : selectedAsset ? (
    <div key={selectedAsset} className="space-y-4">
      <div className="border-b pb-3">
        <p className="text-xs font-medium text-muted-foreground">Selected element</p>
        <h3 className="font-extrabold">{elementLabels[selectedAsset]}</h3>
      </div>
      {positionInputs(assetPositions[selectedAsset][0], (next) => assetPositions[selectedAsset][1]((position) => ({ ...position, ...next })))}
      {selectedAsset in imageSizes && (() => {
        const [size, setSize] = imageSizes[selectedAsset as keyof typeof imageSizes];
        return (
          <div>
            <div className="grid grid-cols-2 gap-2">
              {(["width", "height"] as const).map((dimension) => (
                <div key={dimension} className="space-y-1.5">
                  <Label htmlFor={`editor-asset-${dimension}`} className="text-xs capitalize">{dimension} (px)</Label>
                  <Input id={`editor-asset-${dimension}`} type="number" min={0} value={size[dimension] || ""} placeholder="Auto"
                    onChange={(event) => setSize((previous) => ({ ...previous, [dimension]: Number(event.target.value) }))} />
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">Leave blank for automatic sizing.</p>
          </div>
        );
      })()}
    </div>
  ) : (
    <div className="rounded-xl border border-dashed p-4">
      <p className="font-semibold">Select an item</p>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Choose a field or select an element on the certificate.</p>
    </div>
  );

  if (!editorOpen) return (
    <TemplateStart onChoose={startDesign} onUpload={(file) => void handleImageUpload(file, "background", true)}
      uploading={uploading !== null} workspaceLoading={workspaceLoading} error={uploadError || workspaceError}
      onRetryWorkspace={workspaceError ? () => setWorkspaceAttempt((attempt) => attempt + 1) : undefined} />
  );

  const status = loading || workspaceLoading ? "Loading workspace…" : loadFailed ? "Could not load template" : saving ? "Saving…"
    : uploading ? "Uploading…" : dirty ? "Unsaved changes" : "All changes saved";
  const editorBack = editId && new URLSearchParams(window.location.search).get("from") === "generate"
    ? `/generate?template=${editId}` : "/dashboard?view=templates";

  return (
    <div className="flex h-dvh min-h-[24rem] flex-col bg-card">
      <header className="shrink-0 border-b">
        <div className="flex min-h-16 items-center gap-2 px-3 py-2 sm:gap-3 sm:px-5">
          <Button variant="ghost" size="icon" className="shrink-0" asChild>
            <Link to={editorBack} aria-label="Exit template editor"><ArrowLeft /></Link>
          </Button>
          <div className="min-w-0 flex-1">
            <h1 ref={editorTitle} tabIndex={-1} className="text-xs font-semibold text-muted-foreground outline-none">Template editor</h1>
            <Input ref={templateTitleInput} value={templateName} aria-label="Template name" disabled={editorDisabled}
              aria-invalid={Boolean(nameError)} aria-describedby={nameError ? "editor-name-error" : undefined}
              onChange={(event) => { setTemplateName(event.target.value); setNameError(""); }}
              className="h-8 w-full max-w-sm border-transparent bg-transparent px-1 text-sm font-bold sm:text-base" />
          </div>
          <p role="status" className="hidden pr-2 text-xs text-muted-foreground sm:block">{status}</p>
          <Button size="sm" onClick={() => void handleSave()} disabled={editorDisabled || !orgId || uploading !== null}>
            {saving ? <Loader2 className="animate-spin" /> : <Save />}
            {isEditMode ? "Update template" : "Save template"}
          </Button>
        </div>
        <p role="status" className="px-4 pb-2 text-xs text-muted-foreground sm:hidden">{status}</p>
        {nameError && <p role="alert" id="editor-name-error" className="px-4 pb-2 text-sm text-destructive sm:ml-12">{nameError}</p>}
        {workspaceError && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-t bg-destructive/5 px-4 py-2 text-sm">
            <span>{workspaceError}</span>
            <Button variant="outline" size="sm" onClick={() => setWorkspaceAttempt((attempt) => attempt + 1)}>Try again</Button>
          </div>
        )}
      </header>
      <main className="flex min-h-0 flex-1 overflow-hidden">
        {desktop && !previewing && (
          <aside aria-label="Template tools" className="w-52 shrink-0 overflow-y-auto border-r bg-card p-3 xl:w-60 xl:p-4">
            <div role="group" aria-label="Editing tools" className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
              <Button size="sm" className="px-1.5" variant={toolPanel === "fields" ? "outline" : "ghost"}
                aria-pressed={toolPanel === "fields"} onClick={() => setToolPanel("fields")}>Fields</Button>
              <Button size="sm" className="px-1.5" variant={toolPanel === "design" ? "outline" : "ghost"}
                aria-pressed={toolPanel === "design"} onClick={() => setToolPanel("design")}>Design</Button>
            </div>
            <fieldset disabled={editorDisabled} className="min-w-0">{toolPanel === "fields" ? fieldTools : designTools}</fieldset>
          </aside>
        )}
        <section aria-label="Certificate canvas" className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#f0edf6]">
          <div className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b bg-card/80 px-4 py-1.5">
            <div className="flex flex-wrap items-center gap-x-2">
              <h2 className="text-sm font-bold">{previewing ? "Certificate preview" : "Certificate"}</h2>
              <span className="text-xs text-muted-foreground">Sample data</span>
            </div>
            <Button variant="outline" size="sm" className="bg-card" disabled={editorDisabled}
              onClick={() => { setMobilePanel(null); setPreviewing(!previewing); }}>
              {previewing ? <PenTool /> : <Eye />} {previewing ? "Back to editing" : "Preview"}
            </Button>
          </div>
          <div ref={containerRef} className="flex min-h-0 flex-1 items-center justify-center overflow-hidden">
            <div className="relative shrink-0 shadow-[0_14px_36px_#26174028]" style={{ width: CANVAS_WIDTH * canvasScale, height: CANVAS_HEIGHT * canvasScale }}>
              {previewing ? (
                <CertificatePreview template={documentSettings} fields={fields.map(toPreviewField)}
                  recipientData={sampleData} recipientName={recipientName} orgName={orgName || "Example issuer"}
                  canvasWidth={CANVAS_WIDTH} canvasHeight={CANVAS_HEIGHT} />
              ) : (
          <div
            ref={canvasRef}
            onPointerDown={handleCanvasPointerDown}
            className="touch-none bg-white"
            style={{
              width: CANVAS_WIDTH,
              height: CANVAS_HEIGHT,
              transform: `scale(${canvasScale})`,
              transformOrigin: "top left",
              backgroundImage: backgroundUrl ? `url("${backgroundUrl}")` : undefined,
              backgroundSize: "cover",
              backgroundPosition: "center",
              fontFamily: CERTIFICATE_FONT_FAMILY,
              position: "absolute",
              top: 0,
              left: 0,
            }}
          >
            {/* Logo overlay — draggable */}
            {logoUrl && (
              <img
                src={logoUrl}
                alt="Logo"
                onPointerDown={(e) => handlePointerDown("logo", e)}
                className={`absolute h-12 object-contain cursor-move select-none touch-none ${
                  selectedAsset === "logo" ? "ring-2 ring-primary ring-offset-1" : "hover:ring-1 hover:ring-border"
                }`}
                style={{
                  left: `${logoPos.x}%`,
                  top: `${logoPos.y}%`,
                  transform: "translate(-50%, -50%)",
                  width: logoSize.width > 0 ? `${logoSize.width}px` : "auto",
                  height: logoSize.height > 0 ? `${logoSize.height}px` : "50px",
                }}
                draggable={false}
              />
            )}

            {/* Signature overlay — draggable */}
            {signatureUrl && (
              <img
                src={signatureUrl}
                alt="Signature"
                onPointerDown={(e) => handlePointerDown("signature", e)}
                className={`absolute h-10 object-contain cursor-move select-none touch-none ${
                  selectedAsset === "signature" ? "ring-2 ring-primary ring-offset-1" : "hover:ring-1 hover:ring-border"
                }`}
                style={{
                  left: `${signaturePos.x}%`,
                  top: `${signaturePos.y}%`,
                  transform: "translate(-50%, -50%)",
                  width: signatureSize.width > 0 ? `${signatureSize.width}px` : "auto",
                  height: signatureSize.height > 0 ? `${signatureSize.height}px` : "40px",
                }}
                draggable={false}
              />
            )}

            {/* Seal overlay — draggable */}
            {sealUrl && (
              <img
                src={sealUrl}
                alt="Seal"
                onPointerDown={(e) => handlePointerDown("seal", e)}
                className={`absolute h-16 object-contain cursor-move select-none touch-none ${
                  selectedAsset === "seal" ? "ring-2 ring-primary ring-offset-1" : "hover:ring-1 hover:ring-border"
                }`}
                style={{
                  left: `${sealPos.x}%`,
                  top: `${sealPos.y}%`,
                  transform: "translate(-50%, -50%)",
                  width: sealSize.width > 0 ? `${sealSize.width}px` : "auto",
                  height: sealSize.height > 0 ? `${sealSize.height}px` : "60px",
                }}
                draggable={false}
              />
            )}

            {/* QR Code placeholder — draggable */}
            {showQrCode && (
              <div
                onPointerDown={(e) => handlePointerDown("qrCode", e)}
                className={`absolute cursor-move select-none touch-none flex flex-col items-center ${
                  selectedAsset === "qrCode" ? "ring-2 ring-primary ring-offset-1" : "hover:ring-1 hover:ring-border"
                }`}
                style={{
                  left: `${qrCodePos.x}%`,
                  top: `${qrCodePos.y}%`,
                  transform: "translate(-50%, -50%)",
                }}
              >
                <div className="w-[80px] h-[80px] border-2 border-dashed border-muted-foreground/60 bg-background/50 rounded flex items-center justify-center">
                  <span className="text-[10px] text-muted-foreground font-medium">QR</span>
                </div>
                <span className="text-[7px] text-muted-foreground mt-0.5">Scan to verify</span>
              </div>
            )}

            {/* Certificate ID placeholder — draggable */}
            {showCertificateId && (
              <div
                onPointerDown={(e) => handlePointerDown("certId", e)}
                className={`absolute cursor-move select-none touch-none px-2 py-0.5 rounded ${
                  selectedAsset === "certId" ? "ring-2 ring-primary ring-offset-1" : "hover:ring-1 hover:ring-border"
                }`}
                style={{
                  left: `${certIdPos.x}%`,
                  top: `${certIdPos.y}%`,
                  transform: "translate(-50%, -50%)",
                }}
              >
                <span className="text-[9px] text-muted-foreground">Certificate ID: CERT-XXXXXX</span>
              </div>
            )}

            {/* Organization Name placeholder — draggable */}
            {showOrgName && (
              <div
                onPointerDown={(e) => handlePointerDown("orgName", e)}
                className={`absolute cursor-move select-none touch-none px-2 py-0.5 rounded ${
                  selectedAsset === "orgName" ? "ring-2 ring-primary ring-offset-1" : "hover:ring-1 hover:ring-border"
                }`}
                style={{
                  left: `${orgNamePos.x}%`,
                  top: `${orgNamePos.y}%`,
                  transform: "translate(-50%, -50%)",
                }}
              >
                <span className="text-[10px] font-bold text-foreground/70">{orgName || "Example issuer"}</span>
              </div>
            )}

            {/* Draggable fields */}
            {fields.map((field) => {
              const isSelected = selectedField === field.id;
              const align = (field.textAlign || "left") as "left" | "center" | "right";
              return (
                <div key={field.id}>
                  <div
                    onPointerDown={(e) => handlePointerDown(field.id, e)}
                    className="absolute cursor-move select-none touch-none"
                    style={{
                      left: `${field.xPosition}%`,
                      top: getTextAnchorTop(field.yPosition, field.fontSize, field.verticalAlign),
                      transform: getTextAnchorTransform(field.textAlign, field.verticalAlign),
                      fontSize: field.fontSize,
                      lineHeight: LINE_HEIGHT_RATIO,
                      fontWeight: field.fontWeight === "bold" ? "bold" : "normal",
                      color: field.fontColor,
                      textAlign: align,
                      maxWidth: field.maxWidth || undefined,
                      whiteSpace: field.label.includes("{{") ? "normal" : "nowrap",
                      wordBreak: field.label.includes("{{") ? "break-word" : "normal",
                    }}
                  >
                    {resolveFieldValue(field, { recipientName, recipientData: sampleData })}
                    <span className={`absolute inset-0 rounded pointer-events-none transition-shadow ${isSelected ? "ring-2 ring-primary ring-offset-1 shadow-md" : "ring-0"}`} />
                  </div>

                  {dragging === field.id && (
                    <>
                      <div
                        className="absolute pointer-events-none bg-primary/20"
                        style={{ left: `${field.xPosition}%`, top: 0, width: "1px", height: "100%", transform: "translateX(-0.5px)" }}
                      />
                      <div
                        className="absolute pointer-events-none bg-primary/20"
                        style={{ left: 0, top: `${field.yPosition}%`, width: "100%", height: "1px", transform: "translateY(-0.5px)" }}
                      />
                      <div
                        className="absolute pointer-events-none rounded-full bg-accent ring-2 ring-background shadow"
                        style={{ left: `${field.xPosition}%`, top: `${field.yPosition}%`, width: "10px", height: "10px", transform: "translate(-50%, -50%)" }}
                      />
                    </>
                  )}
                </div>
              );
            })}


            {/* Empty state */}
            {!backgroundUrl && fields.length === 0 && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="text-center text-muted-foreground">
                  <Image className="h-12 w-12 mx-auto mb-3 opacity-30" />
                  <p className="text-sm">Add a field from the Fields panel</p>
                </div>
              </div>
            )}
                </div>
              )}
            </div>
          </div>
        </section>

        {desktop && !previewing && (
          <aside aria-label="Properties" className="w-64 shrink-0 overflow-y-auto border-l bg-card p-4 xl:w-72">
            <h2 className="mb-4 font-extrabold tracking-tight">Properties</h2>
            <fieldset className="min-w-0" disabled={editorDisabled}>{properties}</fieldset>
          </aside>
        )}
      </main>
      {!desktop && !previewing && (
        <div className="grid shrink-0 grid-cols-3 gap-1.5 border-t bg-card px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2">
          {([
            ["fields", "Fields", Layers3],
            ["design", "Design", LayoutTemplate],
            ["properties", "Properties", SlidersHorizontal],
          ] as const).map(([panel, label, Icon]) => (
            <Button key={panel} variant={panel === "properties" && (selectedField || selectedAsset) ? "secondary" : "outline"}
              className="h-auto min-h-11 min-w-0 gap-1.5 px-1 py-2 text-xs sm:text-sm"
              disabled={editorDisabled} aria-haspopup="dialog" aria-expanded={mobilePanel === panel}
              onClick={(event) => { panelTrigger.current = event.currentTarget; setMobilePanel(panel); }}><Icon /> {label}</Button>
          ))}
        </div>
      )}
      <Sheet open={mobilePanel !== null} onOpenChange={(open) => { if (!open) setMobilePanel(null); }}>
        <SheetContent side="bottom" aria-describedby={undefined} className="max-h-[80dvh] overflow-y-auto rounded-t-2xl bg-card p-5"
          onOpenAutoFocus={(event) => { event.preventDefault(); sheetTitle.current?.focus(); }}
          onCloseAutoFocus={(event) => { event.preventDefault(); panelTrigger.current?.focus(); }}>
          <SheetTitle ref={sheetTitle} tabIndex={-1} className="mb-4 pr-7 outline-none">
            {mobilePanel === "fields" ? "Fields" : mobilePanel === "design" ? "Design" : "Properties"}
          </SheetTitle>
          <fieldset disabled={editorDisabled} className="min-w-0">
            {mobilePanel === "fields" ? fieldTools : mobilePanel === "design" ? designTools : properties}
          </fieldset>
        </SheetContent>
      </Sheet>
    </div>
  );
};

export default TemplateBuilder;
