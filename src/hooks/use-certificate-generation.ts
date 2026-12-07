import { useState, useCallback, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { generateSerialNumber, type GenerationConfig } from "@/lib/certificate-generator";
import JSZip from "jszip";
import { toast } from "@/hooks/use-toast";
import { certificateFileName, getCertificatePdf, saveCertificateFile } from "@/lib/certificate-download";

interface BatchRow {
  templateId: string;
  recipientName: string;
  recipientEmail?: string;
  recipientData: Record<string, string>;
}

interface BatchDesign {
  templateId: string;
  config: GenerationConfig;
  verificationFields: string[];
}

interface GeneratedCertificateFile {
  serialNumber: string;
  recipientName: string;
  pdfUrl: string;
  pdfBlob?: Blob;
}

interface GenerationResult {
  batchId: string;
  success: number;
  failed: number;
  certificates: GeneratedCertificateFile[];
}

interface QueueGenerationArgs {
  rows: BatchRow[];
  designs: BatchDesign[];
  organizationId: string;
  batchName: string;
}

interface BatchSubmission {
  key: string;
  requestId: string;
  rows: Json;
  batchId?: string;
}

const yieldToBrowser = () => new Promise((resolve) => window.setTimeout(resolve, 0));
const pollDelay = 2_500;

const pause = (milliseconds: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) {
    reject(new DOMException("Certificate polling stopped.", "AbortError"));
    return;
  }
  const stop = () => {
    window.clearTimeout(timer);
    reject(new DOMException("Certificate polling stopped.", "AbortError"));
  };
  const timer = window.setTimeout(() => {
    signal.removeEventListener("abort", stop);
    resolve();
  }, milliseconds);
  signal.addEventListener("abort", stop, { once: true });
});

export const useCertificateGeneration = () => {
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [total, setTotal] = useState(0);
  const polling = useRef<AbortController | null>(null);
  const submission = useRef<BatchSubmission | null>(null);

  useEffect(() => () => polling.current?.abort(), []);

  const generateBatch = useCallback(async ({
    rows, designs, organizationId, batchName,
  }: QueueGenerationArgs): Promise<GenerationResult> => {
    polling.current?.abort();
    const controller = new AbortController();
    polling.current = controller;
    setGenerating(true);
    setTotal(rows.length);
    setProgress(0);

    try {
      const key = JSON.stringify({ organizationId, batchName, designs, rows });
      if (submission.current && submission.current.key !== key) {
        throw new Error("A previous submission may already be queued. Restore the previous review settings or check Batches before issuing again.");
      }
      const attempt: BatchSubmission = submission.current ??= {
        key,
        requestId: crypto.randomUUID(),
        rows: rows.map((row) => ({
          template_id: row.templateId,
          recipient_name: row.recipientName,
          recipient_email: row.recipientEmail || null,
          recipient_data: row.recipientData,
          serial_number: generateSerialNumber(),
        })),
      };
      if (!attempt.batchId) {
        const { data, error, status: queueStatus } = await supabase.rpc("queue_certificate_generation_v2", {
          _organization_id: organizationId,
          _name: batchName,
          _rows: attempt.rows,
          _designs: designs.map((design) => ({
            template_id: design.templateId,
            config: design.config as unknown as Json,
            verification_fields: design.verificationFields,
          })),
          _request_id: attempt.requestId,
        });
        if (error || !data) {
          if (queueStatus >= 400 && queueStatus < 500 && ![408, 409, 429].includes(queueStatus) && submission.current === attempt) {
            submission.current = null;
          }
          throw error ?? new Error("Could not confirm the batch. Retry to check the same submission.");
        }
        attempt.batchId = data;
      }
      const batchId = attempt.batchId;

      let status = "pending";
      let pollFailures = 0;
      let delay = pollDelay;
      while (status !== "completed" && status !== "failed") {
        await pause(delay, controller.signal);
        const { data: batch, error: pollError } = await supabase.from("certificate_batches")
          .select("status, generated_count, failed_count, total_count")
          .eq("id", batchId)
          .single();
        if (pollError) {
          // A transient network failure must not invite a duplicate batch.
          pollFailures += 1;
          delay = Math.min(30_000, pollDelay * 2 ** Math.min(pollFailures, 4));
          continue;
        }
        if (!batch) throw new Error("This batch is no longer available.");
        pollFailures = 0;
        delay = pollDelay;
        status = batch.status;
        setTotal(batch.total_count);
        setProgress(Math.min(batch.total_count, batch.generated_count + batch.failed_count));
      }

      const files: GeneratedCertificateFile[] = [];
      let offset = 0;
      while (true) {
        controller.signal.throwIfAborted();
        const { data: certificates, error: loadError } = await supabase.from("certificates")
          .select("serial_number, recipient_name, pdf_url")
          .eq("batch_id", batchId)
          .not("pdf_url", "is", null)
          .order("created_at")
          .order("id")
          .range(offset, offset + 999);
        if (loadError) throw loadError;
        if (!certificates?.length) break;
        for (const certificate of certificates) {
          if (certificate.pdf_url) files.push({
            serialNumber: certificate.serial_number,
            recipientName: certificate.recipient_name,
            pdfUrl: certificate.pdf_url,
          });
        }
        offset += certificates.length;
      }
      setProgress(rows.length);
      if (submission.current === attempt) submission.current = null;
      return {
        batchId,
        success: files.length,
        failed: Math.max(0, rows.length - files.length),
        certificates: files,
      };
    } finally {
      if (polling.current === controller) {
        polling.current = null;
        setGenerating(false);
      }
    }
  }, []);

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

  return { generateBatch, downloadBatchAsZip, generating, progress, total, hasPendingSubmission: submission.current !== null };
};
