import { useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  generateSerialNumber,
  type CertificateData,
  type CertificateRenderer,
} from "@/lib/certificate-generator";
import JSZip from "jszip";
import { toast } from "@/hooks/use-toast";
import { CERTIFICATE_PDF_BUCKET, certificateFileName, getCertificatePdf, privateCertificatePdf, saveCertificateFile } from "@/lib/certificate-download";

interface BatchRow {
  recipientName: string;
  recipientEmail?: string;
  recipientData: Record<string, string>;
}

interface GeneratedCertificateFile {
  serialNumber: string;
  recipientName: string;
  pdfUrl: string;
  pdfBlob?: Blob;
}

interface GenerationResult {
  success: number;
  failed: number;
  certificates: GeneratedCertificateFile[];
}

const yieldToBrowser = () => new Promise((resolve) => window.setTimeout(resolve, 0));

export const useCertificateGeneration = () => {
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [total, setTotal] = useState(0);

  const generateBatch = useCallback(
    async (
      rows: BatchRow[],
      renderPdf: CertificateRenderer,
      issuedAt: string,
      organizationId: string,
      templateId: string,
      batchId: string,
      verificationFields: string[],
    ): Promise<GenerationResult> => {
      setGenerating(true);
      setTotal(rows.length);
      setProgress(0);

      const results: GenerationResult = { success: 0, failed: 0, certificates: [] };

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const serialNumber = generateSerialNumber();
        let draftId: string | undefined;
        let pdfPath: string | undefined;

        try {
          const certData: CertificateData = {
            recipientName: row.recipientName,
            recipientEmail: row.recipientEmail,
            recipientData: row.recipientData,
            serialNumber,
            verificationToken: "",
          };

          const { data: certRecord, error: insertError } = await supabase
            .from("certificates")
            .insert({
              organization_id: organizationId,
              template_id: templateId,
              batch_id: batchId,
              serial_number: serialNumber,
              recipient_name: row.recipientName,
              recipient_email: row.recipientEmail || null,
              recipient_data: row.recipientData,
              verification_fields: verificationFields,
              status: "draft",
              issued_at: issuedAt,
            })
            .select("id, verification_token")
            .single();

          if (insertError) throw insertError;

          draftId = certRecord.id;
          certData.verificationToken = certRecord.verification_token;
          const pdfBytes = await renderPdf(certData);
          const pdfBuffer = new Uint8Array(pdfBytes.length);
          pdfBuffer.set(pdfBytes);
          const pdfBlob = new Blob([pdfBuffer.buffer], { type: "application/pdf" });

          pdfPath = `${organizationId}/${batchId}/${certRecord.id}.pdf`;
          const { error: uploadError } = await supabase.storage
            .from(CERTIFICATE_PDF_BUCKET)
            .upload(pdfPath, pdfBlob, { contentType: "application/pdf" });

          if (uploadError) throw uploadError;

          const pdfUrl = privateCertificatePdf(pdfPath);

          const { error: updateError } = await supabase
            .from("certificates")
            .update({ pdf_url: pdfUrl, status: "active" })
            .eq("id", certRecord.id)
            .select("id")
            .single();

          if (updateError) throw updateError;

          results.success++;
          results.certificates.push({
            serialNumber,
            recipientName: row.recipientName,
            pdfUrl,
          });
        } catch (err) {
          console.error("Certificate generation failed", err);
          results.failed++;
          if (draftId) {
            const { data: discarded } = await supabase.from("certificates")
              .delete().eq("id", draftId).eq("status", "draft").select("id").maybeSingle();
            if (discarded && pdfPath) await supabase.storage.from(CERTIFICATE_PDF_BUCKET).remove([pdfPath]);
          }
          if (typeof err === "object" && err && "code" in err && err.code === "PT402") {
            results.failed += rows.length - i - 1;
            setProgress(rows.length);
            break;
          }
        }

        setProgress(i + 1);

        if ((i + 1) % 5 === 0) {
          await supabase
            .from("certificate_batches")
            .update({
              status: "processing",
              generated_count: results.success,
            })
            .eq("id", batchId);
          await yieldToBrowser();
        }
      }

      await supabase
        .from("certificate_batches")
        .update({
          status: results.failed === rows.length ? "failed" : "completed",
          generated_count: results.success,
        })
        .eq("id", batchId);

      setGenerating(false);
      return results;
    },
    []
  );

  const downloadBatchAsZip = useCallback(
    async (certificates: GeneratedCertificateFile[], batchName: string) => {
      const zip = new JSZip();

      for (let i = 0; i < certificates.length; i++) {
        const cert = certificates[i];
        const pdfBlob = cert.pdfBlob ?? await getCertificatePdf(cert.pdfUrl);

        zip.file(certificateFileName(cert.recipientName, cert.serialNumber), pdfBlob);

        if ((i + 1) % 5 === 0) {
          await yieldToBrowser();
        }
      }

      const zipBlob = await zip.generateAsync({ type: "blob" });
      saveCertificateFile(zipBlob, `${batchName.replace(/\s+/g, "_")}_certificates.zip`);

      toast({ title: "Download complete", description: `${certificates.length} certificates downloaded.` });
    },
    []
  );

  return { generateBatch, downloadBatchAsZip, generating, progress, total };
};
