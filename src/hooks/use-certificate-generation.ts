import { useState, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { GenerationConfig } from "@/lib/certificate-generator";

interface BatchRow {
  templateId: string;
  recipientName: string;
  recipientEmail?: string;
  recipientPhone?: string;
  recipientData: Record<string, string>;
}

interface BatchDesign {
  templateId: string;
  config: GenerationConfig;
  verificationFields: string[];
}

interface IssueArgs {
  rows: BatchRow[];
  designs: BatchDesign[];
  organizationId: string;
  batchName: string;
  /** When the issuer ends validity. Leave it out for a certificate that stays valid for life. */
  validUntil?: string;
}

export const useCertificateGeneration = () => {
  const [generating, setGenerating] = useState(false);
  const submission = useRef<{ key: string; requestId: string } | null>(null);

  /** Charge the credits and save every record in one step. Returns the batch ID. */
  const issueBatch = useCallback(async ({ rows, designs, organizationId, batchName, validUntil }: IssueArgs): Promise<string> => {
    setGenerating(true);
    try {
      const key = JSON.stringify({ organizationId, batchName, designs, rows, validUntil });
      if (submission.current && submission.current.key !== key) {
        throw new Error("A previous submission may already be issued. Restore the previous review settings or check Batches before issuing again.");
      }
      const attempt = submission.current ??= { key, requestId: crypto.randomUUID() };
      const { data, error, status } = await supabase.rpc("issue_certificates", {
        _organization_id: organizationId,
        _name: batchName,
        _rows: rows.map((row) => ({
          template_id: row.templateId,
          recipient_name: row.recipientName,
          recipient_email: row.recipientEmail || null,
          recipient_phone: row.recipientPhone || null,
          recipient_data: row.recipientData,
        })),
        _designs: designs.map((design) => ({
          template_id: design.templateId,
          config: design.config as unknown as Json,
          verification_fields: design.verificationFields,
        })),
        _request_id: attempt.requestId,
        ...(validUntil && { _valid_until: validUntil }),
      });
      if (error || !data) {
        // A rejected request issued nothing. Anything else may have gone through, so a retry reuses the request ID.
        if (status >= 400 && status < 500 && ![408, 409, 429].includes(status)) submission.current = null;
        throw error ?? new Error("Could not confirm the batch. Retry to check the same submission.");
      }
      submission.current = null;
      return data;
    } finally {
      setGenerating(false);
    }
  }, []);

  return { issueBatch, generating, hasPendingSubmission: submission.current !== null };
};
