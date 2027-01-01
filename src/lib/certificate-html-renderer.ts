/** DOM renderer for the certificate preview. */
import QRCode from "qrcode";
import { certificateFieldWidth } from "./certificate-page";
import { certificateArtwork, isBrandColor } from "./certificate-brand";
import { resolveFieldValue, sanitizeText } from "./certificate-layout";
import { certificateTextAnchorStyle, certificateTextDefaults, createCertificateTextSvg, layoutCertificateText, type CertificateTextSettings } from "./certificate-text";

export interface RenderField {
  id?: string;
  field_key: string;
  label: string;
  x_position: number;
  y_position: number;
  font_size: number;
  font_color: string;
  font_weight: string;
  text_align: string;
  vertical_align?: string | null;
  max_width: number | null;
  fit_mode?: string | null;
  min_font_size?: number | null;
  max_lines?: number | null;
}

export interface RenderTemplate {
  background_url: string | null;
  logo_url: string | null;
  signature_url: string | null;
  seal_url: string | null;
  logo_x: number; logo_y: number;
  signature_x: number; signature_y: number;
  seal_x: number; seal_y: number;
  logo_width: number; logo_height: number;
  signature_width: number; signature_height: number;
  seal_width: number; seal_height: number;
  show_qr_code: boolean;
  show_certificate_id: boolean;
  show_org_name: boolean;
  qr_code_x: number; qr_code_y: number;
  qr_size?: number | null;
  cert_id_x: number; cert_id_y: number;
  org_name_x: number; org_name_y: number;
}

export interface RenderOptions {
  template: RenderTemplate;
  fields: RenderField[];
  recipientName: string;
  recipientData: Record<string, string>;
  orgName: string;
  orgColor?: string | null;
  /** Real cert id to display (preview can pass placeholder) */
  certificateId?: string;
  /** Real QR code data URL — when omitted, a dashed placeholder box is shown */
  qrDataUrl?: string;
  showQertiva?: boolean;
  canvasWidth: number;
  canvasHeight: number;
}

const setStyles = (el: HTMLElement, styles: Partial<CSSStyleDeclaration>) => {
  Object.assign(el.style, styles);
};

const absDiv = (styles: Partial<CSSStyleDeclaration>) => {
  const d = document.createElement("div");
  setStyles(d, { position: "absolute", ...styles });
  return d;
};

function certificateTextElement(value: string, settings: CertificateTextSettings, color: string,
  x: number, y: number, align = "center", vertical = "middle") {
  const layout = layoutCertificateText(value, settings);
  const element = absDiv({
    ...certificateTextAnchorStyle(layout, x, y, align, vertical),
    width: `${layout.width}px`,
    height: `${layout.height}px`,
    color,
  });
  element.appendChild(createCertificateTextSvg(layout, align));
  return element;
}

/**
 * Build the certificate DOM into the given container.
 * Container is sized to canvasWidth x canvasHeight at 1:1 (no scale).
 * Caller is responsible for any wrapper scaling/positioning.
 */
export const renderCertificateInto = (container: HTMLElement, opts: RenderOptions) => {
  const { template: t, fields, recipientName, recipientData, orgName, orgColor, certificateId, qrDataUrl, canvasWidth, canvasHeight } = opts;

  const background = certificateArtwork(t.background_url, opts.showQertiva);

  // Reset container
  container.innerHTML = "";
  setStyles(container, {
    position: "relative",
    width: `${canvasWidth}px`,
    height: `${canvasHeight}px`,
    backgroundColor: "#ffffff",
    backgroundImage: background ? `url("${background}")` : "none",
    backgroundSize: "cover",
    backgroundPosition: "center",
    overflow: "hidden",
  });

  const data = { recipientName, recipientData };

  // Dynamic text fields
  for (const f of fields) {
    const value = resolveFieldValue({ fieldKey: f.field_key, label: f.label }, data);
    if (!value) continue;
    container.appendChild(certificateTextElement(value, {
      fontSize: f.font_size,
      fontWeight: f.font_weight,
      maxWidth: certificateFieldWidth(f.max_width, canvasWidth),
      minFontSize: f.min_font_size,
      maxLines: f.max_lines,
      fitMode: f.fit_mode,
    }, f.font_color || "#000", Number(f.x_position), Number(f.y_position), f.text_align || "left", f.vertical_align || "middle"));
  }

  // QR code
  if (t.show_qr_code !== false) {
    const qrSize = Math.max(24, Math.min(240, Number(t.qr_size ?? 80)));
    const wrap = absDiv({
      left: `${Number(t.qr_code_x ?? 90)}%`,
      top: `${Number(t.qr_code_y ?? 90)}%`,
      transform: "translate(-50%, -50%)",
      width: `${qrSize}px`,
      height: `${qrSize}px`,
    });
    if (qrDataUrl) {
      const img = document.createElement("img");
      img.src = qrDataUrl;
      img.alt = "Verification QR code";
      setStyles(img, { width: `${qrSize}px`, height: `${qrSize}px`, display: "block" });
      wrap.appendChild(img);
      const caption = opts.showQertiva ? certificateTextDefaults.brandedQrCaption : certificateTextDefaults.qrCaption;
      const cap = certificateTextElement(caption.text, caption, "#808080", 50, 100, "center", "top");
      cap.style.marginTop = `${caption.gap}px`;
      wrap.appendChild(cap);
    } else {
      const box = document.createElement("div");
      setStyles(box, {
        width: `${qrSize}px`, height: `${qrSize}px`,
        border: "2px dashed rgba(100,100,100,0.6)",
        backgroundColor: "rgba(255,255,255,0.5)",
        borderRadius: "4px",
        display: "flex", alignItems: "center", justifyContent: "center",
        boxSizing: "border-box",
        fontSize: "9px", color: "#808080", fontWeight: "500",
      });
      box.textContent = "QR";
      wrap.appendChild(box);
    }
    container.appendChild(wrap);
  }

  // Certificate ID
  if (t.show_certificate_id !== false) {
    container.appendChild(certificateTextElement(`Certificate ID: ${sanitizeText(certificateId || "QRT-0000-0000")}`,
      certificateTextDefaults.certificateId, "#808080", Number(t.cert_id_x ?? 50), Number(t.cert_id_y ?? 90)));
  }

  // Organization name
  if (t.show_org_name !== false) {
    container.appendChild(certificateTextElement(sanitizeText(orgName || "Org Name"), certificateTextDefaults.issuer,
      isBrandColor(orgColor) ? orgColor : "#141e32", Number(t.org_name_x ?? 10), Number(t.org_name_y ?? 90)));
  }

  // Logo
  if (t.logo_url) {
    const img = document.createElement("img");
    img.src = t.logo_url;
    img.crossOrigin = "anonymous";
    setStyles(img, {
      position: "absolute",
      left: `${Number(t.logo_x ?? 50)}%`,
      top: `${Number(t.logo_y ?? 5)}%`,
      transform: "translate(-50%, -50%)",
      height: t.logo_height > 0 ? `${t.logo_height}px` : "50px",
      width: t.logo_width > 0 ? `${t.logo_width}px` : "auto",
      objectFit: "contain",
    });
    container.appendChild(img);
  }

  // Signature
  if (t.signature_url) {
    const img = document.createElement("img");
    img.src = t.signature_url;
    img.crossOrigin = "anonymous";
    setStyles(img, {
      position: "absolute",
      left: `${Number(t.signature_x ?? 25)}%`,
      top: `${Number(t.signature_y ?? 85)}%`,
      transform: "translate(-50%, -50%)",
      height: t.signature_height > 0 ? `${t.signature_height}px` : "40px",
      width: t.signature_width > 0 ? `${t.signature_width}px` : "auto",
      objectFit: "contain",
    });
    container.appendChild(img);
  }

  // Seal
  if (t.seal_url) {
    const img = document.createElement("img");
    img.src = t.seal_url;
    img.crossOrigin = "anonymous";
    setStyles(img, {
      position: "absolute",
      left: `${Number(t.seal_x ?? 80)}%`,
      top: `${Number(t.seal_y ?? 82)}%`,
      transform: "translate(-50%, -50%)",
      height: t.seal_height > 0 ? `${t.seal_height}px` : "60px",
      width: t.seal_width > 0 ? `${t.seal_width}px` : "auto",
      objectFit: "contain",
    });
    container.appendChild(img);
  }
};

/** Wait for all <img> children inside container to load (or error). */
export const waitForImages = (container: HTMLElement): Promise<void> => {
  const imgs = Array.from(container.querySelectorAll("img"));
  return Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete && img.naturalWidth > 0) return resolve();
          img.addEventListener("load", () => resolve(), { once: true });
          img.addEventListener("error", () => resolve(), { once: true });
        })
    )
  ).then(() => undefined);
};

/** Helper: build a QR code data URL for embedding. */
export const buildQrDataUrl = (url: string, margin = 1) =>
  QRCode.toDataURL(url, {
    width: 200,
    margin,
    color: { dark: "#1a2540", light: "#ffffff" },
    errorCorrectionLevel: "M",
  });
