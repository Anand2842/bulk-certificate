import { useState, useRef, useEffect, useLayoutEffect } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ShieldCheck,
  ArrowLeft,
  Upload,
  Eye,
  Layers3,
  LayoutTemplate,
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
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import CertificatePreview, { type PreviewField } from "@/components/CertificatePreview";
import { TemplateGallery } from "@/components/TemplateGallery";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { useCertificateUsage } from "@/components/UsageMeter";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { hasGrowthPlan } from "@/lib/usage";
import { normalizeVerticalAlign, resolveFieldValue, sanitizeText } from "@/lib/certificate-layout";
import { certificateDesigns, designSettings, unreviewedDesigns, type CertificateDesign } from "@/lib/certificate-designs";
import {
  artworkTypes, backgroundTypes, certificateFieldWidth, certificatePage, certificatePagePreset, certificatePagePresets, defaultCertificatePage,
  backgroundPictureNote, isCertificatePageSide, maxArtworkBytes, maxCertificatePageSide, minCertificatePageSide,
} from "@/lib/certificate-page";
import { buildQrDataUrl } from "@/lib/certificate-html-renderer";
import {
  certificateTextAnchorStyle, certificateTextDefaults, createCertificateTextSvg, layoutCertificateText,
  loadCertificateTextFonts, scriptFontsFor, type CertificateTextLayout,
} from "@/lib/certificate-text";
import { defaultWorkspaceName, resolveWorkspace } from "@/lib/workspace";
import { languages } from "@/lib/verify-languages";
import { emptyIssuerProfile, isBrandColor, issuerColorFields, issuerProfileColumns, verificationCtaUrl, type IssuerProfile } from "@/lib/certificate-brand";
import { cn, errorMessage } from "@/lib/utils";

const signedOffLanguages = languages.filter(({ signedOff }) => signedOff);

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
  fitMode: "shrink" | "wrap" | "shrink_wrap";
  minFontSize: number;
  maxLines: number;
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
  { fieldKey: "recipient_name", label: "Recipient Name", xPosition: 50, yPosition: 45, fontSize: 28, fontColor: "#1a1a2e", fontWeight: "bold", textAlign: "center", verticalAlign: "middle", maxWidth: 600, fitMode: "shrink_wrap", minFontSize: 8, maxLines: 2 },
  { fieldKey: "course", label: "Course Name", xPosition: 50, yPosition: 58, fontSize: 16, fontColor: "#444444", fontWeight: "normal", textAlign: "center", verticalAlign: "middle", maxWidth: 500, fitMode: "shrink_wrap", minFontSize: 8, maxLines: 1 },
  { fieldKey: "date", label: "Date", xPosition: 50, yPosition: 70, fontSize: 14, fontColor: "#666666", fontWeight: "normal", textAlign: "center", verticalAlign: "middle", maxWidth: 300, fitMode: "shrink_wrap", minFontSize: 8, maxLines: 1 },
];

const BLANK_FIELD: FieldItem = {
  ...DEFAULT_FIELDS[0], id: "recipient-name", label: "Recipient name", yPosition: 50,
};
const DEFAULT_ARTWORK = {
  logo: { position: { x: 50, y: 5 }, size: { width: 0, height: 50 } },
  signature: { position: { x: 25, y: 85 }, size: { width: 0, height: 40 } },
  seal: { position: { x: 80, y: 82 }, size: { width: 0, height: 60 } },
};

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
    fitMode: field.fit_mode === "shrink" || field.fit_mode === "wrap" ? field.fit_mode : "shrink_wrap",
    minFontSize: field.min_font_size ?? 8,
    maxLines: field.max_lines ?? (field.field_key === "recipient_name" ? 2 : 1),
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
  fit_mode: field.fitMode,
  min_font_size: field.minFontSize,
  max_lines: field.maxLines,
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
const editorTools = [
  ["templates", "Templates", LayoutTemplate],
  ["fields", "Fields", Layers3],
  ["artwork", "Artwork", Image],
] as const;
type EditorTool = (typeof editorTools)[number][0];
type EditorPanel = EditorTool | "properties";
type CanvasReplacement = { design?: CertificateDesign; file?: File };

const isElementKind = (target: string): target is ElementKind =>
  Object.prototype.hasOwnProperty.call(elementLabels, target);
const clampPosition = (value: number) => Math.max(0, Math.min(100, value));

function EditorCertificateText({ layout, align }: { layout: CertificateTextLayout; align: string }) {
  return <span ref={(element) => element?.replaceChildren(createCertificateTextSvg(layout, align))} />;
}

const TemplateBuilder = () => {
  const { user } = useAuth();
  const userId = user?.id;
  const navigate = useNavigate();
  const { id: editId } = useParams<{ id: string }>();
  const isEditMode = !!editId;
  const canvasRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState<CanvasReplacement | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [sampleQr, setSampleQr] = useState<string>();
  const [loadedFonts, setLoadedFonts] = useState<string | null>(null);
  const textFontsReady = loadedFonts !== null;
  const [uploading, setUploading] = useState<ImageKind | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [backgroundPixels, setBackgroundPixels] = useState<{ url: string; width: number; height: number } | null>(null);
  const [nameError, setNameError] = useState("");
  const [workspaceLoading, setWorkspaceLoading] = useState(!isEditMode);
  const [workspaceError, setWorkspaceError] = useState("");
  const [workspaceAttempt, setWorkspaceAttempt] = useState(0);

  const [templateName, setTemplateName] = useState("Untitled template");
  const [pagePreset, setPagePreset] = useState("a4");
  const [pageWidth, setPageWidth] = useState(String(defaultCertificatePage.width));
  const [pageHeight, setPageHeight] = useState(String(defaultCertificatePage.height));
  const pageDimensionsValid = isCertificatePageSide(Number(pageWidth)) && isCertificatePageSide(Number(pageHeight));
  const { width: canvasWidth, height: canvasHeight } = certificatePage(Number(pageWidth), Number(pageHeight));
  const landscape = canvasWidth >= canvasHeight;
  const [backgroundUrl, setBackgroundUrl] = useState<string | null>(null);
  const backgroundNote = backgroundPixels && backgroundPixels.url === backgroundUrl ? backgroundPictureNote(backgroundPixels, { width: canvasWidth, height: canvasHeight }) : "";
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [signatureUrl, setSignatureUrl] = useState<string | null>(null);
  const [sealUrl, setSealUrl] = useState<string | null>(null);

  const [logoPos, setLogoPos] = useState<AssetPosition>(DEFAULT_ARTWORK.logo.position);
  const [signaturePos, setSignaturePos] = useState<AssetPosition>(DEFAULT_ARTWORK.signature.position);
  const [sealPos, setSealPos] = useState<AssetPosition>(DEFAULT_ARTWORK.seal.position);

  const [logoSize, setLogoSize] = useState<AssetSize>(DEFAULT_ARTWORK.logo.size);
  const [signatureSize, setSignatureSize] = useState<AssetSize>(DEFAULT_ARTWORK.signature.size);
  const [sealSize, setSealSize] = useState<AssetSize>(DEFAULT_ARTWORK.seal.size);

  const [showQrCode, setShowQrCode] = useState(true);
  const [showCertificateId, setShowCertificateId] = useState(true);
  const [showOrgName, setShowOrgName] = useState(true);
  const [qrCodePos, setQrCodePos] = useState<AssetPosition>({ x: designSettings.qr_code_x, y: designSettings.qr_code_y });
  const [qrSize, setQrSize] = useState(designSettings.qr_size);
  const [certIdPos, setCertIdPos] = useState<AssetPosition>({ x: designSettings.cert_id_x, y: designSettings.cert_id_y });
  const [orgNamePos, setOrgNamePos] = useState<AssetPosition>({ x: designSettings.org_name_x, y: designSettings.org_name_y });

  const [fields, setFields] = useState<FieldItem[]>([BLANK_FIELD]);
  const [dragging, setDragging] = useState<string | null>(null);
  const drag = useRef<{ target: string; pointer: number; startX: number; startY: number; position: AssetPosition; moved: boolean } | null>(null);
  const [selectedField, setSelectedField] = useState<string | null>(null);
  const [selectedAsset, setSelectedAsset] = useState<ElementKind | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(isEditMode);
  const [loadFailed, setLoadFailed] = useState(false);
  const [desktop, setDesktop] = useState(() => window.matchMedia("(min-width: 1024px)").matches);
  const [toolPanel, setToolPanel] = useState<EditorTool>(isEditMode ? "fields" : "templates");
  const [mobilePanel, setMobilePanel] = useState<EditorPanel | null>(() => !desktop && !isEditMode ? "templates" : null);
  const panelTrigger = useRef<HTMLElement | null>(null);
  const templatesTrigger = useRef<HTMLButtonElement>(null);
  const replacementTrigger = useRef<HTMLElement | null>(null);
  const sheetTitle = useRef<HTMLHeadingElement>(null);
  const savedSnapshot = useRef<string | null>(null);
  const canvasBaseline = useRef<string | null>(null);
  const issuerEdited = useRef({ name: false, logo: false });
  const [orgId, setOrgId] = useState<string | null>(null);
  const usage = useCertificateUsage(orgId);
  const [orgName, setOrgName] = useState<string>("");
  const [orgLogoUrl, setOrgLogoUrl] = useState<string | null>(null);
  const [savedIssuerProfile, setSavedIssuerProfile] = useState<IssuerProfile>(emptyIssuerProfile);
  const [issuerProfileChanges, setIssuerProfileChanges] = useState<Partial<IssuerProfile>>({});
  const issuerProfile = { ...savedIssuerProfile, ...issuerProfileChanges };
  const issuerColor = isBrandColor(issuerProfile.brand_primary_color) ? issuerProfile.brand_primary_color : null;
  const templateTitleInput = useRef<HTMLInputElement>(null);

  const [canvasScale, setCanvasScale] = useState(1);
  const containerRef = useRef<HTMLDivElement>(null);

  // Auto-scale canvas to fit container using ResizeObserver
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateScale = () => {
      const { clientWidth, clientHeight } = el;
      const pad = clientWidth < 500 ? 28 : 56;
      const scaleX = (clientWidth - pad) / canvasWidth;
      const scaleY = (clientHeight - pad) / canvasHeight;
      setCanvasScale(Math.max(0.1, Math.min(1, scaleX, scaleY)));
    };
    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(el);
    return () => ro.disconnect();
  }, [canvasWidth, canvasHeight]);

  useEffect(() => {
    if (!userId || isEditMode) return;
    let active = true;
    setWorkspaceLoading(true);
    setWorkspaceError("");
    async function prepareWorkspace(userId: string) {
      try {
        const org = await resolveWorkspace(userId);
        const { data, error } = await supabase.from("organizations")
          .select(`logo_url, ${issuerProfileColumns}` as const).eq("id", org.id).single();
        if (error) throw error;
        if (!active) return;
        const { logo_url, ...profile } = data;
        setOrgId(org.id);
        if (!issuerEdited.current.name) setOrgName(org.name === defaultWorkspaceName ? "" : org.name);
        if (!issuerEdited.current.logo) setOrgLogoUrl(logo_url);
        setSavedIssuerProfile(profile);
        const color = profile.brand_primary_color;
        if (color) setFields((current) => current.map((field) => field === BLANK_FIELD ? { ...field, fontColor: color } : field));
      } catch {
        if (active) setWorkspaceError("Could not load your workspace. Try again to save or upload.");
      } finally {
        if (active) setWorkspaceLoading(false);
      }
    }
    void prepareWorkspace(userId);
    return () => { active = false; };
  }, [userId, isEditMode, workspaceAttempt]);

  useEffect(() => {
    if (!previewing || sampleQr || !showQrCode) return;
    void buildQrDataUrl(new URL("/verify", window.location.origin).href).then(setSampleQr, () => {});
  }, [previewing, sampleQr, showQrCode]);

  const example = [...certificateDesigns, ...unreviewedDesigns].find((design) => design.artwork === backgroundUrl);
  const canvasText = JSON.stringify([orgName, fields.map(({ label }) => label), example?.sampleName, example?.sampleData]);
  useEffect(() => {
    let active = true;
    void loadCertificateTextFonts(canvasText).then(() => {
      if (active) setLoadedFonts(scriptFontsFor(canvasText)); // a newly loaded font measures the text again
    }).catch((error) => {
      if (active) console.error("Could not load certificate editor fonts", error);
    });
    return () => { active = false; };
  }, [canvasText]);

  // Load existing template for edit mode
  useEffect(() => {
    if (!editId || !userId) return;
    let active = true;
    const loadTemplate = async () => {
      setLoading(true);
      setLoadFailed(false);
      savedSnapshot.current = null;
      canvasBaseline.current = null;
      try {
        const [tmplRes, fieldsRes] = await Promise.all([
          supabase.from("templates").select("*").eq("id", editId).single(),
          supabase.from("template_fields").select("*").eq("template_id", editId).order("sort_order"),
        ]);
        if (!active) return;
        const t = tmplRes.data;
        if (!t) { toast({ title: "Template not found", variant: "destructive" }); navigate("/dashboard?view=templates"); return; }
        if (fieldsRes.error) throw fieldsRes.error;
        const { data: issuer, error: issuerError } = await supabase.from("organizations")
          .select(`name, logo_url, ${issuerProfileColumns}` as const).eq("id", t.organization_id).single();
        if (issuerError) throw issuerError;
        if (!active) return;
        const { name: issuerName, logo_url, ...profile } = issuer;
        setOrgId(t.organization_id);
        setOrgName(issuerName === defaultWorkspaceName ? "" : issuerName);
        setOrgLogoUrl(logo_url);
        setSavedIssuerProfile(profile);
        setIssuerProfileChanges({});
        setTemplateName(t.name);
        setPageWidth(String(t.width_px));
        setPageHeight(String(t.height_px));
        setPagePreset(certificatePagePreset(t.width_px, t.height_px)?.id ?? "custom");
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
        setQrSize(Number(t.qr_size ?? 80));
        setCertIdPos({ x: Number(t.cert_id_x ?? 50), y: Number(t.cert_id_y ?? 90) });
        setOrgNamePos({ x: Number(t.org_name_x ?? 10), y: Number(t.org_name_y ?? 90) });

        const loadedFields = fieldsRes.data.map(fromSavedField);
        setFields(loadedFields.length ? loadedFields : DEFAULT_FIELDS.map((field) => ({ ...field, id: field.fieldKey })));
        setSelectedField(null);
        setSelectedAsset(null);
      } catch (error) {
        if (!active) return;
        setLoadFailed(true);
        toast({ title: "Failed to load template", description: errorMessage(error, "Try opening the template again."), variant: "destructive" });
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadTemplate();
    return () => { active = false; };
  }, [editId, userId, navigate]);

  function selectField(id: string) {
    setSelectedField(id);
    setSelectedAsset(null);
  }

  function selectElement(kind: ElementKind) {
    setSelectedAsset(kind);
    setSelectedField(null);
  }

  function startDesign(design?: CertificateDesign, artwork?: string) {
    const nextFields = design ? design.fields.map(fromSavedField)
      : [issuerColor ? { ...BLANK_FIELD, fontColor: issuerColor } : BLANK_FIELD];
    if (design) {
      setPagePreset("a4");
      setPageWidth(String(defaultCertificatePage.width));
      setPageHeight(String(defaultCertificatePage.height));
    }
    canvasBaseline.current = null;
    setFields(nextFields);
    setLogoUrl(null);
    setSignatureUrl(null);
    setSealUrl(null);
    setLogoPos(DEFAULT_ARTWORK.logo.position);
    setSignaturePos(DEFAULT_ARTWORK.signature.position);
    setSealPos(DEFAULT_ARTWORK.seal.position);
    setLogoSize(DEFAULT_ARTWORK.logo.size);
    setSignatureSize(DEFAULT_ARTWORK.signature.size);
    setSealSize(DEFAULT_ARTWORK.seal.size);
    setQrCodePos({ x: designSettings.qr_code_x, y: designSettings.qr_code_y });
    setQrSize(designSettings.qr_size);
    setCertIdPos({ x: designSettings.cert_id_x, y: designSettings.cert_id_y });
    setOrgNamePos({ x: designSettings.org_name_x, y: designSettings.org_name_y });
    setBackgroundUrl(artwork ?? design?.artwork ?? null);
    setUploadError("");
    selectField(nextFields[0].id);
    setMobilePanel(null);
  }

  function applyReplacement({ design, file }: CanvasReplacement) {
    if (file) void handleImageUpload(file, "background", true);
    else startDesign(design);
  }

  function requestReplacement(next: CanvasReplacement) {
    if (editorDisabled || uploading) return;
    if (canvasBaseline.current !== null && canvasSnapshot !== canvasBaseline.current) {
      replacementTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setReplacement(next);
    } else {
      applyReplacement(next);
    }
  }

  async function handleImageUpload(file: File, type: ImageKind, startWithUpload = false) {
    if (uploading) return;
    setUploadError("");
    if (!orgId) {
      setUploadError("Your workspace is unavailable. Try again before uploading.");
      return;
    }
    if (!(type === "background" ? backgroundTypes : artworkTypes).split(",").includes(file.type) || file.size > maxArtworkBytes) {
      setUploadError(`Choose a ${type === "background" ? "PDF, " : ""}PNG, JPEG or WebP picture up to 10 MB.`);
      return;
    }

    setUploading(type);
    try {
      if (file.type === "application/pdf") {
        try {
          file = await (await import("@/lib/pdf-picture")).pdfPicture(file);
        } catch {
          setUploadError("This PDF could not be used. It must have one page and no password. You can also save it as a PNG and upload that.");
          return;
        }
      }
      // A renamed or damaged file is refused here, before it is stored.
      const picture = await createImageBitmap(file);
      const { width, height } = picture;
      picture.close();
      const ext = file.name.split(".").pop()?.replace(/[^a-z0-9]/gi, "") || "image";
      const path = `${orgId}/${type}-${crypto.randomUUID()}.${ext}`;
      const bucket = supabase.storage.from("certificate-templates");
      const { error } = await bucket.upload(path, file);
      if (error) throw error;
      const url = bucket.getPublicUrl(path).data.publicUrl;
      if (type === "background") setBackgroundPixels({ url, width, height });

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

  function selectCanvasItem(target: string) {
    if (isElementKind(target)) selectElement(target);
    else selectField(target);
  }

  function openProperties(target: string, trigger: HTMLElement) {
    selectCanvasItem(target);
    if (!desktop) {
      if (!mobilePanel) panelTrigger.current = trigger;
      setMobilePanel("properties");
    }
  }

  function moveCanvasItem(target: string, position: AssetPosition) {
    const x = Math.round(clampPosition(position.x) * 100) / 100;
    const y = Math.round(clampPosition(position.y) * 100) / 100;
    if (isElementKind(target)) assetPositions[target][1]({ x, y });
    else updateField(target, { xPosition: x, yPosition: y });
  }

  function canvasItemProps(target: string, label: string, position: AssetPosition, selected: boolean) {
    return {
      role: "button",
      tabIndex: editorDisabled ? -1 : 0,
      "aria-label": label,
      "aria-pressed": selected,
      "aria-disabled": editorDisabled,
      onFocus: () => { if (!editorDisabled) selectCanvasItem(target); },
      onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
        if (editorDisabled || event.button !== 0 || drag.current) return;
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { target, pointer: event.pointerId, startX: event.clientX, startY: event.clientY, position, moved: false };
        selectCanvasItem(target);
      },
      onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
        if (editorDisabled) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openProperties(target, event.currentTarget);
          return;
        }
        const step = event.shiftKey ? 5 : 1;
        switch (event.key) {
          case "ArrowLeft": moveCanvasItem(target, { ...position, x: position.x - step }); break;
          case "ArrowRight": moveCanvasItem(target, { ...position, x: position.x + step }); break;
          case "ArrowUp": moveCanvasItem(target, { ...position, y: position.y - step }); break;
          case "ArrowDown": moveCanvasItem(target, { ...position, y: position.y + step }); break;
          default: return;
        }
        event.preventDefault();
      },
    };
  }

  function handlePointerMove(event: React.PointerEvent) {
    const active = drag.current;
    if (!active || active.pointer !== event.pointerId || editorDisabled || !canvasRef.current) return;
    const dx = event.clientX - active.startX;
    const dy = event.clientY - active.startY;
    if (!active.moved && Math.hypot(dx, dy) < 3) return;
    active.moved = true;
    setDragging(active.target);
    const rect = canvasRef.current.getBoundingClientRect();
    moveCanvasItem(active.target, {
      x: active.position.x + dx / rect.width * 100,
      y: active.position.y + dy / rect.height * 100,
    });
  }

  function handlePointerEnd(event: React.PointerEvent) {
    const active = drag.current;
    if (!active || active.pointer !== event.pointerId) return;
    drag.current = null;
    setDragging(null);
    if (event.type === "pointerup" && !active.moved && event.target instanceof HTMLElement && !editorDisabled) {
      openProperties(active.target, event.target.closest<HTMLElement>('[role="button"]') ?? event.target);
    }
  }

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
      fontColor: issuerColor ?? "#333333",
      fontWeight: "normal",
      textAlign: "center",
      verticalAlign: "middle",
      maxWidth: 600,
      fitMode: "shrink_wrap",
      minFontSize: 8,
      maxLines: 2,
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
    width_px: canvasWidth,
    height_px: canvasHeight,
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
    qr_size: qrSize,
    cert_id_x: certIdPos.x,
    cert_id_y: certIdPos.y,
    org_name_x: orgNamePos.x,
    org_name_y: orgNamePos.y,
  };

  const handleSave = async () => {
    if (!userId || !orgId || uploading || saving) return;
    if (!pageDimensionsValid) {
      toast({ title: "Invalid page size", description: `Enter whole numbers from ${minCertificatePageSide} to ${maxCertificatePageSide} pt.`, variant: "destructive" });
      return;
    }
    if (!templateName.trim()) {
      setNameError("Enter a template name.");
      templateTitleInput.current?.focus();
      return;
    }
    setNameError("");
    const profilePatch = { ...issuerProfileChanges };
    if (issuerColorFields.some(({ key }) => profilePatch[key] != null && !isBrandColor(profilePatch[key]))) {
      toast({ title: "Invalid issuer colour", description: "Enter a six-digit hex colour such as #24376A.", variant: "destructive" });
      return;
    }
    if ("verification_description" in profilePatch) {
      profilePatch.verification_description = profilePatch.verification_description?.trim() || null;
    }
    if ("share_caption" in profilePatch) profilePatch.share_caption = profilePatch.share_caption?.trim() || null;
    if ("verification_cta_label" in profilePatch || "verification_cta_url" in profilePatch) {
      const label = issuerProfile.verification_cta_label?.trim() || null;
      const url = verificationCtaUrl(issuerProfile.verification_cta_url);
      if ((label || issuerProfile.verification_cta_url?.trim()) && (!label || !url)) {
        toast({ title: "Invalid verification link", description: "Enter a button label and a valid HTTPS URL, or clear both.", variant: "destructive" });
        return;
      }
      profilePatch.verification_cta_label = label;
      profilePatch.verification_cta_url = url;
    }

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
    let oldFieldRows: Tables<"template_fields">[] = [];
    let deletedOldRows = false;

    try {
      const issuer = {
        ...profilePatch,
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
          .insert({ ...templatePayload, organization_id: orgId, created_by: userId })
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
          const { error: restoreErr } = await supabase.from("template_fields").insert(oldFieldRows);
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
      navigate("/dashboard?view=templates");
    } catch (error) {
      toast({
        title: "Error saving template",
        description:
          errorMessage(error, "Save failed.") +
          " Your changes are still in the editor — please try again.",
        variant: "destructive",
      });
      // Deliberately do NOT navigate away — user keeps their in-memory work.
    } finally {
      setSaving(false);
    }
  };

  const selectedFieldData = fields.find((field) => field.id === selectedField);
  const canvasSnapshot = JSON.stringify({ documentSettings, fields });
  const snapshot = JSON.stringify({ canvasSnapshot, pageWidth, pageHeight, templateName, orgName, orgLogoUrl, issuerProfile });

  useLayoutEffect(() => {
    if (loading || loadFailed) return;
    canvasBaseline.current ??= canvasSnapshot;
    if (isEditMode) savedSnapshot.current ??= snapshot;
  });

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
  const editorDisabled = loading || loadFailed || saving || uploading !== null;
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
  const sampleData = { ...SAMPLE_VALUES, ...example?.sampleData };
  const recipientName = example?.sampleName ?? "Avery Patel";
  const { qrCaption, certificateId, issuer } = certificateTextDefaults;
  const qrLayout = layoutCertificateText(qrCaption.text, qrCaption);
  const idLayout = layoutCertificateText("Certificate ID: QRT-0000-0000", certificateId);
  const issuerLayout = textFontsReady ? layoutCertificateText(sanitizeText(orgName || "Example issuer"), issuer) : null;
  sampleData.recipient_name = recipientName;
  for (const field of fields) {
    if (!sampleData[field.fieldKey]) sampleData[field.fieldKey] = field.label || "Sample value";
    for (const [, key] of field.label.matchAll(/\{\{([^}]+)\}\}/g)) {
      const fieldKey = key.trim();
      sampleData[fieldKey] ||= sampleData[fieldKey.toLowerCase()] || fieldKey.replace(/_/g, " ");
    }
  }

  const templateTools = (
    <TemplateGallery query={query} onSearch={setQuery} selectedDesign={example?.id}
      onChoose={(design) => requestReplacement({ design })} onUpload={(file) => requestReplacement({ file })}
      uploading={uploading === "background"} canUpload={Boolean(orgId)} />
  );

  const fieldTools = (
    <div className="space-y-4">
      <div className="space-y-1.5">
        {fields.map((field) => (
          <button key={field.id} type="button" aria-pressed={selectedField === field.id}
            onClick={(event) => openProperties(field.id, event.currentTarget)}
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

  const artworkTools = (
    <div className="space-y-5">
      <section aria-label="Background and images">
        <div className="grid gap-2">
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
                  <input type="file" accept={type === "background" ? backgroundTypes : artworkTypes} className="sr-only" disabled={!orgId || uploading !== null}
                    aria-label={`${url ? "Replace" : "Upload"} ${label.toLowerCase()}`}
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = "";
                      if (file) void handleImageUpload(file, type as ImageKind);
                    }} />
                </label>
                {url && type !== "background" && (
                  <Button variant="ghost" className="h-8 px-2 text-xs" aria-label={`Position ${label.toLowerCase()}`}
                    onClick={(event) => openProperties(type, event.currentTarget)}>Position</Button>
                )}
              </div>
            </div>
          ))}
        </div>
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
                aria-label={`Position ${elementLabels[kind].toLowerCase()}`} onClick={(event) => openProperties(kind, event.currentTarget)}>Adjust position</button>}
            </div>
          ))}
        </div>
      </details>

      <details className="rounded-xl border bg-card p-3">
        <summary className="cursor-pointer text-sm font-bold">Issuer settings</summary>
        <div className="mt-3 space-y-3">
          <p className="text-xs leading-relaxed text-muted-foreground">These details appear on your workspace’s verification pages. A new issuer name applies to certificates you issue from now on.</p>
          <div className="space-y-1.5">
            <Label htmlFor="editor-organization-name" className="text-xs">Issuer name</Label>
            <Input id="editor-organization-name" value={orgName} onChange={(e) => { setOrgName(e.target.value); issuerEdited.current.name = true; }} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="editor-organization-logo" className="text-xs">Issuer logo URL</Label>
            <Input id="editor-organization-logo" type="url" value={orgLogoUrl ?? ""} placeholder="https://example.com/logo.png"
              onChange={(e) => { setOrgLogoUrl(e.target.value || null); issuerEdited.current.logo = true; }} />
          </div>
          {issuerColorFields.map(({ key, label }) => (
            <div key={key} className="space-y-1.5">
              <Label htmlFor={`editor-${key}`} className="text-xs">{label}</Label>
              <div className="flex gap-1.5">
                <input type="color" aria-label={`Choose ${label.toLowerCase()}`} className="h-10 w-8 shrink-0 rounded-lg border bg-card"
                  value={isBrandColor(issuerProfile[key]) ? issuerProfile[key] : "#000000"}
                  onChange={(event) => setIssuerProfileChanges((previous) => ({ ...previous, [key]: event.target.value }))} />
                <Input id={`editor-${key}`} className="min-w-0 px-2" placeholder="#24376A" maxLength={7}
                  value={issuerProfile[key] ?? ""}
                  onChange={(event) => setIssuerProfileChanges((previous) => ({ ...previous, [key]: event.target.value || null }))} />
              </div>
            </div>
          ))}
          {signedOffLanguages.length > 1 && (
            <div className="space-y-1.5">
              <Label htmlFor="editor-issuer-language" className="text-xs">Language for recipients</Label>
              <select id="editor-issuer-language" className="h-10 w-full rounded-lg border border-input bg-card px-2 text-sm"
                value={issuerProfile.language ?? "en"}
                onChange={(event) => setIssuerProfileChanges((previous) => ({ ...previous, language: event.target.value }))}>
                {signedOffLanguages.map(({ code, nativeName }) => <option key={code} value={code}>{nativeName}</option>)}
              </select>
              <p className="text-xs text-muted-foreground">Used on the verification page and in emails, for certificates you issue from now on.</p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="editor-issuer-description" className="text-xs">Public issuer description</Label>
            <textarea id="editor-issuer-description" rows={3} maxLength={500}
              className="w-full rounded-md border bg-background p-2 text-sm"
              value={issuerProfile.verification_description ?? ""}
              onChange={(event) => setIssuerProfileChanges((previous) => ({ ...previous, verification_description: event.target.value || null }))} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="editor-issuer-link-label" className="text-xs">Verification button label</Label>
            <Input id="editor-issuer-link-label" maxLength={80} value={issuerProfile.verification_cta_label ?? ""}
              onChange={(event) => setIssuerProfileChanges((previous) => ({ ...previous, verification_cta_label: event.target.value || null }))} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="editor-issuer-link" className="text-xs">Verification button URL</Label>
            <Input id="editor-issuer-link" type="url" maxLength={2048} placeholder="https://example.com"
              value={issuerProfile.verification_cta_url ?? ""}
              onChange={(event) => setIssuerProfileChanges((previous) => ({ ...previous, verification_cta_url: event.target.value || null }))} />
          </div>
          {hasGrowthPlan(usage.data) && (
            <div className="space-y-1.5">
              <Label htmlFor="editor-share-caption" className="text-xs">Words for sharing</Label>
              <textarea id="editor-share-caption" rows={2} maxLength={300} placeholder="I finished {certificate} at {issuer}."
                className="w-full rounded-md border bg-background p-2 text-sm"
                value={issuerProfile.share_caption ?? ""}
                onChange={(event) => setIssuerProfileChanges((previous) => ({ ...previous, share_caption: event.target.value || null }))} />
              <p className="text-xs text-muted-foreground">Recipients start from these words when they share, and can change them. {"{certificate}"} and {"{issuer}"} are filled in for you.</p>
            </div>
          )}
        </div>
      </details>
    </div>
  );

  const positionInputs = (position: AssetPosition, update: (next: Partial<AssetPosition>) => void) => (
    <div className="grid grid-cols-2 gap-2">
      <div className="space-y-1.5">
        <Label htmlFor="editor-x" className="text-xs">Across (%)</Label>
        <Input id="editor-x" type="number" value={position.x} min={0} max={100} step={0.01}
          onChange={(e) => update({ x: clampPosition(Number(e.target.value)) })} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="editor-y" className="text-xs">Down (%)</Label>
        <Input id="editor-y" type="number" value={position.y} min={0} max={100} step={0.01}
          onChange={(e) => update({ y: clampPosition(Number(e.target.value)) })} />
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
          <Label htmlFor="editor-color-hex">Text colour</Label>
          <div className="flex gap-1.5">
            <input type="color" aria-label="Choose text colour" className="h-10 w-8 shrink-0 cursor-pointer rounded-lg border bg-card"
              value={/^#[0-9a-f]{6}$/i.test(selectedFieldData.fontColor) ? selectedFieldData.fontColor : "#000000"}
              onChange={(event) => updateField(selectedFieldData.id, { fontColor: event.target.value })} />
            <Input id="editor-color-hex" className="min-w-0 px-2" value={selectedFieldData.fontColor}
              onChange={(event) => updateField(selectedFieldData.id, { fontColor: event.target.value })} />
          </div>
          <div className="flex gap-1.5">
            {issuerColorFields.map(({ key, label }) => {
              const color = issuerProfile[key];
              return isBrandColor(color) && (
                <button key={key} type="button" aria-label={`Use issuer ${label.toLowerCase()}`} title={`Use issuer ${label.toLowerCase()}`}
                  className="size-7 rounded-md border focus-visible:ring-2 focus-visible:ring-ring"
                  style={{ backgroundColor: color }} onClick={() => updateField(selectedFieldData.id, { fontColor: color })} />
              );
            })}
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
              onClick={() => updateField(selectedFieldData.id, { textAlign: align })}>{align === "center" ? "centre" : align}</Button>
          ))}
        </div>
      </div>
      <details className="rounded-xl border bg-card p-3">
        <summary className="cursor-pointer text-sm font-bold">Advanced</summary>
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
          <div className="space-y-1.5">
            <Label htmlFor="editor-fit-mode" className="text-xs">When text is too long</Label>
            <select id="editor-fit-mode" className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              value={selectedFieldData.fitMode}
              onChange={(event) => updateField(selectedFieldData.id, { fitMode: event.target.value as FieldItem["fitMode"] })}>
              <option value="shrink_wrap">Shrink and wrap</option>
              <option value="shrink">Shrink to one line</option>
              <option value="wrap">Wrap at the selected size</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="editor-min-font-size" className="text-xs">Minimum font size</Label>
              <Input id="editor-min-font-size" type="number" min={6} max={72} value={selectedFieldData.minFontSize}
                onChange={(event) => updateField(selectedFieldData.id, { minFontSize: Math.max(6, Math.min(72, Number(event.target.value))) })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="editor-max-lines" className="text-xs">Maximum lines</Label>
              <Input id="editor-max-lines" type="number" min={1} max={6} value={selectedFieldData.maxLines}
                onChange={(event) => updateField(selectedFieldData.id, { maxLines: Math.max(1, Math.min(6, Number(event.target.value))) })} />
            </div>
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
      {selectedAsset === "qrCode" && (
        <div className="space-y-1.5">
          <Label htmlFor="editor-qr-size" className="text-xs">QR size (px)</Label>
          <Input id="editor-qr-size" type="number" min={24} max={240} value={qrSize}
            onChange={(event) => setQrSize(Math.max(24, Math.min(240, Number(event.target.value))))} />
          <p className="text-xs text-muted-foreground">Keep at least 24 px. Prepressed cards usually use 64–96 px.</p>
        </div>
      )}
    </div>
  ) : (
    <div className="rounded-xl border border-dashed p-4">
      <p className="font-semibold">Select an item</p>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Choose a field or select an element on the certificate.</p>
    </div>
  );

  const status = loading || workspaceLoading ? "Loading workspace…" : loadFailed ? "Could not load template" : saving ? "Saving…"
    : uploading ? "Uploading…" : dirty ? "Unsaved changes" : "All changes saved";
  const editorBack = editId && new URLSearchParams(window.location.search).get("from") === "generate"
    ? `/generate?template=${editId}` : "/dashboard?view=templates";
  const tools = { templates: templateTools, fields: fieldTools, artwork: artworkTools, properties };

  return (
    <div className="flex h-dvh min-h-[24rem] flex-col bg-card">
      <header className="shrink-0 border-b">
        <div className="grid min-h-16 grid-cols-[2rem_minmax(0,1fr)_auto_auto] items-center gap-x-2 gap-y-1 px-3 py-2 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto_auto] sm:gap-3 sm:px-5">
          <Button variant="ghost" size="icon" className="col-start-1 row-start-1 size-8 sm:size-10" asChild>
            <Link to={editorBack} aria-label="Exit template editor"><ArrowLeft /></Link>
          </Button>
          <div className="col-span-3 col-start-2 row-start-1 min-w-0 sm:col-span-1">
            <h1 className="truncate text-xs font-semibold text-muted-foreground">Template editor</h1>
            <Input ref={templateTitleInput} value={templateName} aria-label="Template name" disabled={editorDisabled}
              aria-invalid={Boolean(nameError)} aria-describedby={nameError ? "editor-name-error" : undefined}
              onChange={(event) => { setTemplateName(event.target.value); setNameError(""); }}
              className="h-8 w-full max-w-sm border-transparent bg-transparent px-1 text-sm font-bold sm:text-base" />
          </div>
          <p role="status" className="col-span-2 row-start-2 pl-1 text-xs text-muted-foreground sm:col-span-1 sm:row-start-1 sm:pr-2">{status}</p>
          <Button variant="outline" size="sm" className="row-start-2 gap-1 px-2 sm:row-start-1 sm:gap-2 sm:px-3" disabled={editorDisabled}
            aria-label={previewing ? "Back to editing" : "Preview"}
            onClick={() => setPreviewing((previous) => !previous)}>
            {previewing ? <PenTool /> : <Eye />}
            {previewing ? <><span className="sm:hidden">Edit</span><span className="hidden sm:inline">Back to editing</span></> : "Preview"}
          </Button>
          <Button size="sm" className="row-start-2 gap-1 px-2 sm:row-start-1 sm:gap-2 sm:px-3" onClick={() => void handleSave()} disabled={editorDisabled || !orgId}>
            {saving ? <Loader2 className="animate-spin" /> : <Save className="hidden sm:block" />}
            Save template
          </Button>
        </div>
        {nameError && <p role="alert" id="editor-name-error" className="px-4 pb-2 text-sm text-destructive sm:ml-12">{nameError}</p>}
        {backgroundNote && !mobilePanel && <p role="status" className="px-4 pb-2 text-sm text-warning">{backgroundNote}</p>}
        {uploadError && !mobilePanel && <p role="alert" className="px-4 pb-2 text-sm text-destructive">{uploadError}</p>}
        {workspaceError && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-t bg-destructive/5 px-4 py-2 text-sm">
            <span>{workspaceError}</span>
            <Button variant="outline" size="sm" onClick={() => setWorkspaceAttempt((attempt) => attempt + 1)}>Try again</Button>
          </div>
        )}
      </header>
      <main className="flex min-h-0 flex-1 overflow-hidden">
        {desktop && !previewing && (
          <aside aria-label="Template tools" className="flex w-[16.5rem] shrink-0 flex-col border-r bg-card xl:w-[19rem]">
            <div role="group" aria-label="Editing tools" className="m-3 grid shrink-0 grid-cols-3 gap-0.5 rounded-xl bg-muted p-1 xl:mx-4">
              {editorTools.map(([panel, label, Icon]) => (
                <Button key={panel} size="sm" className="h-auto min-w-0 flex-col gap-1 px-1 py-2 text-xs"
                  variant={toolPanel === panel ? "outline" : "ghost"} aria-pressed={toolPanel === panel}
                  onClick={() => setToolPanel(panel)}><Icon /> {label}</Button>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 xl:px-4">
              <fieldset disabled={editorDisabled} className="min-w-0">{tools[toolPanel]}</fieldset>
            </div>
          </aside>
        )}
        <section aria-label="Certificate canvas" className="flex min-h-0 min-w-0 flex-1 flex-col bg-secondary">
          <div className="flex min-h-11 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b bg-card/80 px-4 py-1.5">
            <div className="flex flex-wrap items-center gap-x-2">
              <h2 className="text-sm font-bold">{previewing ? "Certificate preview" : "Certificate"}</h2>
              {previewing && <span className="text-xs text-muted-foreground">Sample data</span>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Page size" className="rounded-md border bg-card px-2 py-1 text-xs" value={pagePreset}
                disabled={editorDisabled} onChange={(event) => {
                  const id = event.target.value;
                  setPagePreset(id);
                  const preset = certificatePagePresets.find((item) => item.id === id);
                  if (preset) {
                    setPageWidth(String(landscape ? preset.height : preset.width));
                    setPageHeight(String(landscape ? preset.width : preset.height));
                  }
                }}>
                {certificatePagePresets.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
                <option value="custom">Custom</option>
              </select>
              <select aria-label="Page orientation" className="rounded-md border bg-card px-2 py-1 text-xs"
                value={landscape ? "landscape" : "portrait"} disabled={editorDisabled || !pageDimensionsValid || canvasWidth === canvasHeight}
                onChange={() => { setPageWidth(pageHeight); setPageHeight(pageWidth); }}>
                <option value="landscape">Landscape</option>
                <option value="portrait">Portrait</option>
              </select>
              {pagePreset === "custom" && (
                <div className="flex flex-wrap items-center gap-1 text-xs">
                  <Input aria-label="Page width in points" type="number" min={minCertificatePageSide} max={maxCertificatePageSide} step={1}
                    className="h-7 w-20 px-1" value={pageWidth} onChange={(event) => setPageWidth(event.target.value)} disabled={editorDisabled} />
                  <span aria-hidden="true">×</span>
                  <Input aria-label="Page height in points" type="number" min={minCertificatePageSide} max={maxCertificatePageSide} step={1}
                    className="h-7 w-20 px-1" value={pageHeight} onChange={(event) => setPageHeight(event.target.value)} disabled={editorDisabled} />
                  <span>pt</span>
                </div>
              )}
            </div>
          </div>
          <div ref={containerRef} className="flex min-h-0 flex-1 items-center justify-center overflow-hidden">
            <div className="relative shrink-0 shadow-[0_14px_36px_#12121628]" style={{ width: canvasWidth * canvasScale, height: canvasHeight * canvasScale }}>
              {previewing ? (
                <CertificatePreview template={documentSettings} fields={fields.map(toPreviewField)}
                  recipientData={sampleData} recipientName={recipientName} orgName={orgName || "Example issuer"} orgColor={issuerColor}
                  certificateId="QRT-2026-SAMPLE" qrDataUrl={sampleQr} showQertiva={usage.data && !hasGrowthPlan(usage.data)} />
              ) : (
          <div
            ref={canvasRef}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onLostPointerCapture={handlePointerEnd}
            className="touch-none overflow-hidden bg-white"
            style={{
              width: canvasWidth,
              height: canvasHeight,
              transform: `scale(${canvasScale})`,
              transformOrigin: "top left",
              backgroundImage: backgroundUrl ? `url("${backgroundUrl}")` : undefined,
              backgroundSize: "cover",
              backgroundPosition: "center",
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
                {...canvasItemProps("logo", elementLabels.logo, logoPos, selectedAsset === "logo")}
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
                {...canvasItemProps("signature", elementLabels.signature, signaturePos, selectedAsset === "signature")}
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
                {...canvasItemProps("seal", elementLabels.seal, sealPos, selectedAsset === "seal")}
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
                {...canvasItemProps("qrCode", elementLabels.qrCode, qrCodePos, selectedAsset === "qrCode")}
                className={`absolute cursor-move select-none touch-none flex flex-col items-center ${
                  selectedAsset === "qrCode" ? "ring-2 ring-primary ring-offset-1" : "hover:ring-1 hover:ring-border"
                }`}
                style={{
                  left: `${qrCodePos.x}%`,
                  top: `${qrCodePos.y}%`,
                  transform: "translate(-50%, -50%)",
                }}
              >
                <div className="border-2 border-dashed border-muted-foreground/60 bg-background/50 rounded flex items-center justify-center"
                  style={{ width: qrSize, height: qrSize }}>
                  <span className="text-[10px] text-muted-foreground font-medium">QR</span>
                </div>
                <div className="absolute left-1/2 top-full -translate-x-1/2 text-[#808080]" style={{ marginTop: qrCaption.gap }}>
                  <EditorCertificateText layout={qrLayout} align="center" />
                </div>
              </div>
            )}

            {/* Certificate ID placeholder — draggable */}
            {showCertificateId && (
              <div
                {...canvasItemProps("certId", elementLabels.certId, certIdPos, selectedAsset === "certId")}
                className={`absolute cursor-move select-none touch-none rounded ${
                  selectedAsset === "certId" ? "ring-2 ring-primary ring-offset-1" : "hover:ring-1 hover:ring-border"
                }`}
                style={{
                  left: `${certIdPos.x}%`,
                  top: `${certIdPos.y}%`,
                  transform: "translate(-50%, -50%)",
                }}
              >
                <div className="text-[#808080]"><EditorCertificateText layout={idLayout} align="center" /></div>
              </div>
            )}

            {/* Organization Name placeholder — draggable */}
            {showOrgName && issuerLayout && (
              <div
                {...canvasItemProps("orgName", elementLabels.orgName, orgNamePos, selectedAsset === "orgName")}
                className={`absolute cursor-move select-none touch-none rounded ${
                  selectedAsset === "orgName" ? "ring-2 ring-primary ring-offset-1" : "hover:ring-1 hover:ring-border"
                }`}
                style={{
                  left: `${orgNamePos.x}%`,
                  top: `${orgNamePos.y}%`,
                  transform: "translate(-50%, -50%)",
                }}
              >
                <div style={{ color: issuerColor ?? "#141e32" }}><EditorCertificateText layout={issuerLayout} align="center" /></div>
              </div>
            )}

            {/* Draggable fields */}
            {textFontsReady && fields.map((field) => {
              const isSelected = selectedField === field.id;
              const align = (field.textAlign || "left") as "left" | "center" | "right";
              const value = resolveFieldValue(field, { recipientName, recipientData: sampleData });
              const layout = layoutCertificateText(value, { ...field, maxWidth: certificateFieldWidth(field.maxWidth, canvasWidth) });
              return (
                <div key={field.id}>
                  <div
                    {...canvasItemProps(field.id, field.label || "Unnamed field", { x: field.xPosition, y: field.yPosition }, isSelected)}
                    className="absolute cursor-move select-none touch-none"
                    style={{
                      ...certificateTextAnchorStyle(layout, field.xPosition, field.yPosition, align, field.verticalAlign),
                      color: field.fontColor,
                      width: layout.width,
                      height: layout.height,
                    }}
                  >
                    <EditorCertificateText layout={layout} align={align} />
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
          {editorTools.map(([panel, label, Icon]) => (
            <Button key={panel} ref={panel === "templates" ? templatesTrigger : undefined}
              variant={(mobilePanel ?? toolPanel) === panel ? "secondary" : "outline"}
              className="h-auto min-h-11 min-w-0 gap-1.5 px-1 py-2 text-xs sm:text-sm"
              disabled={editorDisabled} aria-haspopup="dialog" aria-expanded={mobilePanel === panel}
              onClick={(event) => { panelTrigger.current = event.currentTarget; setToolPanel(panel); setMobilePanel(panel); }}><Icon /> {label}</Button>
          ))}
        </div>
      )}
      <Sheet open={mobilePanel !== null} onOpenChange={(open) => { if (!open) setMobilePanel(null); }}>
        <SheetContent side="bottom" aria-describedby={undefined} overlayClassName="bg-foreground/35"
          className="max-h-[72dvh] overflow-y-auto rounded-t-2xl bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6"
          onOpenAutoFocus={(event) => { event.preventDefault(); sheetTitle.current?.focus(); }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const trigger = panelTrigger.current;
            (trigger?.isConnected ? trigger : templatesTrigger.current)?.focus();
          }}>
          <SheetTitle ref={sheetTitle} tabIndex={-1} className="mb-4 pr-7 outline-none">
            {mobilePanel === "properties" ? selectedAsset ? "Edit artwork" : "Edit field" : editorTools.find(([panel]) => panel === mobilePanel)?.[1]}
          </SheetTitle>
          {backgroundNote && <p role="status" className="mb-3 text-sm text-warning">{backgroundNote}</p>}
          {uploadError && <p role="alert" className="mb-3 text-sm text-destructive">{uploadError}</p>}
          {mobilePanel && <fieldset disabled={editorDisabled} className="min-w-0">{tools[mobilePanel]}</fieldset>}
        </SheetContent>
      </Sheet>
      <AlertDialog open={replacement !== null} onOpenChange={(open) => { if (!open) setReplacement(null); }}>
        <AlertDialogContent className="w-[calc(100%-2rem)] rounded-2xl"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const trigger = replacementTrigger.current;
            if (trigger?.isConnected) trigger.focus();
          }}>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace this canvas?</AlertDialogTitle>
            <AlertDialogDescription>
              This replaces your current fields, artwork, and layout. Your template name and issuer settings will be kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (replacement) applyReplacement(replacement); }}>Replace canvas</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default TemplateBuilder;
