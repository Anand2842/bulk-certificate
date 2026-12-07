import { useEffect, useRef, useState } from "react";
import { renderCertificateInto } from "@/lib/certificate-html-renderer";

export interface PreviewField {
  id: string;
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

export interface PreviewTemplate {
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

interface CertificatePreviewProps {
  template: PreviewTemplate;
  fields: PreviewField[];
  recipientData: Record<string, string>;
  recipientName: string;
  orgName: string;
  certificateId?: string;
  qrDataUrl?: string;
  canvasWidth?: number;
  canvasHeight?: number;
}

/**
 * Certificate preview using the template's saved field positions.
 * Single source of truth → preview and PDF are pixel-identical.
 */
const CertificatePreview = ({
  template,
  fields,
  recipientData,
  recipientName,
  orgName,
  certificateId,
  qrDataUrl,
  canvasWidth = 842,
  canvasHeight = 595,
}: CertificatePreviewProps) => {
  const ref = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const scale = width / canvasWidth;

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!ref.current) return;
    renderCertificateInto(ref.current, {
      template,
      fields,
      recipientName,
      recipientData,
      orgName,
      canvasWidth,
      canvasHeight,
      certificateId,
      qrDataUrl,
    });
  }, [template, fields, recipientName, recipientData, orgName, canvasWidth, canvasHeight, certificateId, qrDataUrl]);

  return (
    <div ref={frame} className="relative w-full overflow-hidden bg-white" style={{ aspectRatio: canvasWidth / canvasHeight }}>
      <div ref={ref} className="absolute left-0 top-0"
        style={{ transform: `scale(${scale})`, transformOrigin: "top left" }} />
    </div>
  );
};

export default CertificatePreview;
