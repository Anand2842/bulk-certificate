import { useEffect, useRef, useState } from "react";
import { renderCertificateInto, type RenderField, type RenderTemplate } from "@/lib/certificate-html-renderer";
import { certificatePage } from "@/lib/certificate-page";
import { loadCertificateTextFonts } from "@/lib/certificate-text";

export type PreviewField = RenderField & { id: string };
export type PreviewTemplate = RenderTemplate & { width_px: number; height_px: number };

interface CertificatePreviewProps {
  template: PreviewTemplate;
  fields: PreviewField[];
  recipientData: Record<string, string>;
  recipientName: string;
  orgName: string;
  orgColor?: string | null;
  certificateId?: string;
  qrDataUrl?: string;
  /** From the issuer's plan. Leave out for a design sample. */
  showQertiva?: boolean;
  /** Shows the artwork before the app starts. Only for artwork without transparency: it is drawn again on top. */
  instant?: boolean;
}

/** Certificate preview using the template's saved dimensions and field positions. */
const CertificatePreview = ({
  template,
  fields,
  recipientData,
  recipientName,
  orgName,
  orgColor,
  certificateId,
  qrDataUrl,
  showQertiva,
  instant,
}: CertificatePreviewProps) => {
  const { width: canvasWidth, height: canvasHeight } = certificatePage(template.width_px, template.height_px);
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
    let current = true;
    void loadCertificateTextFonts(JSON.stringify([recipientName, recipientData, orgName, fields.map(({ label }) => label)])).then(() => {
      if (!current || !ref.current) return;
      renderCertificateInto(ref.current, {
        template,
        fields,
        recipientName,
        recipientData,
        orgName,
        orgColor,
        canvasWidth,
        canvasHeight,
        certificateId,
        qrDataUrl,
        showQertiva,
      });
    }).catch((error) => {
      if (current) console.error("Could not render certificate preview", error);
    });
    return () => { current = false; };
  }, [template, fields, recipientName, recipientData, orgName, orgColor, canvasWidth, canvasHeight, certificateId, qrDataUrl, showQertiva]);

  return (
    <div ref={frame} className="relative w-full overflow-hidden bg-white bg-cover bg-center"
      style={{ aspectRatio: canvasWidth / canvasHeight, backgroundImage: instant ? `url("${template.background_url}")` : undefined }}>
      <div ref={ref} className="absolute left-0 top-0"
        style={{ transform: `scale(${scale})`, transformOrigin: "top left" }} />
    </div>
  );
};

export default CertificatePreview;
