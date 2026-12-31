import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import {
  certificateBadgeFileName, certificateShareText, createCertificateShareBadge, createCertificateShareQr,
} from "@/lib/certificate-share-kit";
import { certificateShareLink, verifyOrigin } from "@/lib/verify-link";

export type ShareableCertificate = Pick<Tables<"certificates">, "id" | "organization_id">;

type ProofFiles = {
  key: string;
  qrPng: string;
  qrSvg: string;
  badge?: string;
  logoMissing?: boolean;
};

export function CertificateShareKitDialog({ certificate, onClose, trigger }: {
  certificate: ShareableCertificate;
  onClose: () => void;
  trigger: HTMLButtonElement | null;
}) {
  const [files, setFiles] = useState<ProofFiles>();
  const [fileError, setFileError] = useState<{ key: string; message: string }>();
  const [retryFiles, setRetryFiles] = useState(0);
  const [feedback, setFeedback] = useState("");
  const linkInput = useRef<HTMLInputElement>(null);
  const recipientInput = useRef<HTMLInputElement>(null);
  const textInput = useRef<HTMLTextAreaElement>(null);

  const certificateQuery = useQuery({
    queryKey: ["certificate-share-status", certificate.id, certificate.organization_id],
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.from("certificates").select("status, verification_token, recipient_token")
        .eq("id", certificate.id).eq("organization_id", certificate.organization_id).abortSignal(signal).maybeSingle();
      if (error) throw error;
      return data;
    },
    refetchInterval: (query) => query.state.data?.status === "active" ? 5000 : false,
  });
  const verifiedActive = certificateQuery.isFetchedAfterMount && !certificateQuery.isError && certificateQuery.data?.status === "active";
  const issuerQuery = useQuery({
    queryKey: ["certificate-share-issuer", certificate.id],
    enabled: verifiedActive,
    queryFn: async ({ signal }) => {
      const [workspace, issued, ownBrand] = await Promise.all([
        supabase.from("organizations").select("name, logo_url, brand_primary_color, brand_accent_color")
          .eq("id", certificate.organization_id).abortSignal(signal).single(),
        supabase.rpc("get_org_branding_for_certificate", { _cert_id: certificate.id }).abortSignal(signal),
        supabase.rpc("has_growth_plan", { _organization_id: certificate.organization_id }).abortSignal(signal),
      ]);
      if (workspace.error || issued.error || ownBrand.error) throw workspace.error ?? issued.error ?? ownBrand.error;
      return { ...workspace.data, showQertiva: !ownBrand.data, name: issued.data[0]?.org_name ?? workspace.data.name };
    },
  });

  const link = verifiedActive && certificateQuery.data?.verification_token
    ? certificateShareLink(verifyOrigin(), certificateQuery.data.verification_token) : "";
  const recipientLink = link && certificateQuery.data ? new URL(`/c/${certificateQuery.data.recipient_token}`, verifyOrigin()).href : "";
  const issuer = issuerQuery.isFetchedAfterMount && !issuerQuery.isError ? issuerQuery.data : undefined;
  const shareText = link && issuer ? certificateShareText(issuer.name, link) : "";
  const filesKey = link && issuer ? JSON.stringify([link, issuer, retryFiles]) : "";
  const currentFiles = filesKey && files?.key === filesKey ? files : undefined;
  const currentFileError = filesKey && fileError?.key === filesKey ? fileError.message : "";

  useEffect(() => {
    if (!filesKey || !issuer) return;
    const brand = issuer;
    const controller = new AbortController();
    const urls: string[] = [];
    const makeUrl = (blob: Blob) => {
      const url = URL.createObjectURL(blob);
      urls.push(url);
      return url;
    };

    async function prepareFiles() {
      const qr = await createCertificateShareQr(link);
      if (controller.signal.aborted) return;
      const prepared = { key: filesKey, qrPng: makeUrl(qr.png), qrSvg: makeUrl(qr.svg) };
      setFiles(prepared);
      try {
        const badge = await createCertificateShareBadge(brand, qr.canvas, brand.showQertiva, controller.signal);
        if (!controller.signal.aborted) setFiles({ ...prepared, badge: makeUrl(badge.png), logoMissing: badge.logoMissing });
      } catch {
        if (!controller.signal.aborted) setFileError({ key: filesKey, message: "Could not create the issuer badge." });
      }
    }

    void prepareFiles().catch(() => {
      if (!controller.signal.aborted) setFileError({ key: filesKey, message: "Could not create the proof files." });
    });
    return () => {
      controller.abort();
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [filesKey, issuer, link]);

  async function copy(field: HTMLInputElement | HTMLTextAreaElement | null, label: string) {
    if (!field?.value) return;
    try {
      if (!navigator.clipboard) throw new Error("Clipboard API unavailable.");
      await navigator.clipboard.writeText(field.value);
      setFeedback(`${label} copied.`);
    } catch {
      field.focus();
      field.select();
      let copied = false;
      try {
        copied = typeof document.execCommand === "function" && document.execCommand("copy");
      } catch {
        // Leave the text selected for the device's copy command.
      }
      setFeedback(copied ? `${label} copied.` : `${label} selected. Use your device’s copy command.`);
    }
  }

  const retry = () => {
    void certificateQuery.refetch();
    if (verifiedActive) void issuerQuery.refetch();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%_-_1rem)] overflow-y-auto rounded-lg p-4 sm:max-w-xl sm:p-6"
        onCloseAutoFocus={(event) => {
          if (!trigger?.isConnected) return;
          event.preventDefault();
          trigger.focus();
        }}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>Share certificate</DialogTitle>
          <DialogDescription>Copy a link for the public or for the recipient, or download proof files.</DialogDescription>
        </DialogHeader>

        {certificateQuery.isError || (verifiedActive && issuerQuery.isError) ? (
          <div className="space-y-2">
            <p role="alert" className="text-sm text-destructive">Could not load the verification link or issuer branding.</p>
            <Button variant="outline" onClick={retry}>Try again</Button>
          </div>
        ) : !certificateQuery.isFetchedAfterMount || (verifiedActive && !issuerQuery.isFetchedAfterMount) ? (
          <p role="status" className="text-sm text-muted-foreground">Loading share options…</p>
        ) : !link ? (
          <p role="status" className="text-sm text-muted-foreground">Share options are available for active certificates.</p>
        ) : issuer && (
          <>
            <div className="min-w-0 space-y-2">
              <Label htmlFor="certificate-share-link">Verification link</Label>
              <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
                <Input ref={linkInput} id="certificate-share-link" value={link} readOnly dir="ltr" className="min-h-11 min-w-0" />
                <Button type="button" variant="outline" className="min-h-11 shrink-0"
                  onClick={() => void copy(linkInput.current, "Verification link")}><Copy /> Copy verification link</Button>
              </div>
            </div>

            <div className="min-w-0 space-y-2">
              <Label htmlFor="certificate-recipient-link">Recipient’s private link</Label>
              <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
                <Input ref={recipientInput} id="certificate-recipient-link" value={recipientLink} readOnly dir="ltr" aria-describedby="certificate-recipient-help" className="min-h-11 min-w-0" />
                <Button type="button" variant="outline" className="min-h-11 shrink-0"
                  onClick={() => void copy(recipientInput.current, "Recipient link")}><Copy /> Copy recipient link</Button>
              </div>
              <p id="certificate-recipient-help" className="text-xs text-muted-foreground">Send this only to the recipient. They can download the certificate, share it and ask you to correct their name.</p>
            </div>

            <div className="min-w-0 space-y-2">
              <Label htmlFor="certificate-share-text">Share text</Label>
              <Textarea ref={textInput} id="certificate-share-text" value={shareText} rows={3} readOnly className="break-words" />
              <Button type="button" variant="outline" className="min-h-11 w-full sm:w-auto"
                onClick={() => void copy(textInput.current, "Share text")}><Copy /> Copy share text</Button>
              <p role="status" className="text-sm text-muted-foreground">{feedback}</p>
            </div>

            <section aria-label="Proof downloads" className="space-y-3 border-t pt-4">
              {currentFiles ? (
                <div className="flex flex-col items-start gap-3 sm:flex-row">
                  <img className="size-28 shrink-0 rounded border bg-white" src={currentFiles.qrPng} alt="QR code for live verification" />
                  <div className="grid w-full min-w-0 gap-2 sm:grid-cols-2">
                    <Button asChild variant="outline" className="min-h-11">
                      <a href={currentFiles.qrPng} download="certificate-qr.png"><Download /> QR PNG</a>
                    </Button>
                    <Button asChild variant="outline" className="min-h-11">
                      <a href={currentFiles.qrSvg} download="certificate-qr.svg"><Download /> QR SVG</a>
                    </Button>
                    {currentFiles.badge ? (
                      <Button asChild variant="outline" className="min-h-11 sm:col-span-2">
                        <a href={currentFiles.badge} download={certificateBadgeFileName(issuer.name)}>
                          <Download /> Verified by badge
                        </a>
                      </Button>
                    ) : !currentFileError && <p role="status" className="text-sm text-muted-foreground sm:col-span-2">Preparing badge…</p>}
                  </div>
                </div>
              ) : !currentFileError && <p role="status" className="text-sm text-muted-foreground">Preparing proof files…</p>}
              {currentFiles?.logoMissing && <p className="text-sm text-muted-foreground">Logo unavailable. The badge uses an issuer mark.</p>}
              {currentFileError && (
                <div className="flex flex-wrap items-center gap-2">
                  <p role="alert" className="text-sm text-destructive">{currentFileError}</p>
                  <Button type="button" size="sm" variant="outline" onClick={() => setRetryFiles((next) => next + 1)}>Retry files</Button>
                </div>
              )}
            </section>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
