import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Helmet } from "react-helmet-async";
import { Link, useParams } from "react-router-dom";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IssuerBrand, PublicLayout } from "@/components/PublicLayout";
import { RecipientShare } from "@/components/RecipientShare";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { certificateFileName, saveCertificateFile } from "@/lib/certificate-download";
import type { GenerationConfig } from "@/lib/certificate-generator";
import { longDate } from "@/lib/usage";
import { errorMessage } from "@/lib/utils";
import { certificateShareLink, verifyOrigin } from "@/lib/verify-link";

interface RecipientView {
  serial_number: string;
  verification_token: string;
  recipient_name: string;
  recipient_data: Record<string, string>;
  status: string;
  issued_at: string;
  valid_until: string | null;
  org_name: string;
  org_logo_url: string | null;
  show_qertiva: boolean;
  language: string | null;
  share_caption: string | null;
  title: string;
  config: GenerationConfig | null;
}

const statusText: Record<string, string> = {
  revoked: "has withdrawn this certificate.",
  reissued: "has replaced this certificate. Ask them for the current one.",
  expired: "has ended this certificate.",
};

/** The page behind a recipient's private link, sent by email or by the issuer. */
const RecipientCertificate = () => {
  const { token = "" } = useParams<{ token: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const certificate = useQuery({
    queryKey: ["recipient-certificate", token],
    queryFn: async () => {
      if (!/^[0-9a-f-]{36}$/i.test(token)) return null;
      const { data, error: failure } = await supabase.rpc("get_recipient_certificate", { _token: token });
      if (failure) throw failure;
      return data as unknown as RecipientView | null;
    },
  });
  const view = certificate.data;
  const log = (event: string) => { void supabase.rpc("log_recipient_event", { _token: token, _event: event }).then(() => {}); };
  const loaded = Boolean(view);

  useEffect(() => {
    if (loaded) void supabase.rpc("log_recipient_event", { _token: token, _event: "certificate_view" }).then(() => {});
  }, [loaded, token]);

  async function makePdf() {
    if (!view?.config) throw new Error("Ask the issuer for this certificate.");
    const { prepareCertificateRenderer } = await import("@/lib/certificate-generator");
    const render = await prepareCertificateRenderer(view.config, verifyOrigin());
    return render({
      recipientName: view.recipient_name, recipientData: view.recipient_data,
      serialNumber: view.serial_number, verificationToken: view.verification_token,
    });
  }

  async function download() {
    if (!view?.config) return;
    setBusy(true);
    setError("");
    try {
      const bytes = await makePdf();
      saveCertificateFile(new Blob([bytes], { type: "application/pdf" }), certificateFileName(view.recipient_name, view.serial_number));
      log("certificate_download");
    } catch {
      setError("Could not make the PDF. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const valid = view?.status === "active" || view?.status === "ended";
  return (
    <PublicLayout brand={certificate.isPending ? <span /> : view?.show_qertiva === false ? <IssuerBrand name={view.org_name} /> : undefined}>
      <Helmet>
        <title>{view ? `Your certificate from ${view.org_name}` : certificate.isPending ? "Your certificate" : "Your certificate · Qertiva"}</title>
        {view?.show_qertiva === false && <link rel="icon" href={view.org_logo_url || "data:,"} />}
        {/* This address is private to the recipient. */}
        <meta name="robots" content="noindex" />
        <meta name="referrer" content="no-referrer" />
      </Helmet>
      {certificate.isPending ? <p role="status" className="text-sm text-muted-foreground">Opening your certificate…</p>
        : certificate.isError ? (
          <div className="space-y-3">
            <h1 className="text-3xl font-extrabold tracking-tight">Connection problem</h1>
            <Button onClick={() => void certificate.refetch()}>Try again</Button>
          </div>
        ) : !view ? (
          <div className="space-y-3">
            <h1 className="text-3xl font-extrabold tracking-tight">Certificate not found</h1>
            <p className="text-sm text-muted-foreground">Open the full link you were sent, or ask the issuer to send it again.</p>
          </div>
        ) : (
          <div className="space-y-6">
            <div>
              {view.org_logo_url && <img src={view.org_logo_url} alt="" className="mb-4 h-12 max-w-48 object-contain object-left" />}
              <h1 className="break-words text-3xl font-extrabold tracking-tight sm:text-4xl">{view.recipient_name}</h1>
              <p className="mt-2 break-words text-muted-foreground">{valid ? `${view.title}, issued by ${view.org_name}` : `${view.org_name} ${statusText[view.status] ?? "has changed this certificate."}`}</p>
            </div>
            <dl className="divide-y text-sm">
              {[["Issued on", longDate(view.issued_at)], ...(view.valid_until ? [["Valid until", longDate(view.valid_until)]] : []), ["Code number", view.serial_number]].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4 py-2.5"><dt className="text-muted-foreground">{label}</dt><dd className="break-all text-right font-medium">{value}</dd></div>
              ))}
            </dl>
            {view.status === "ended" && <p className="rounded-xl border p-4 text-sm"><strong>Validity ended.</strong> Ask {view.org_name} to renew this certificate. Its code and QR code stay the same, and it can be verified either way.</p>}
            {valid && (view.config
              ? <Button size="lg" className="w-full" disabled={busy} onClick={() => void download()}>{busy ? <Loader2 className="animate-spin" /> : <Download />} {busy ? "Making your PDF…" : "Download PDF"}</Button>
              : <p className="text-sm text-muted-foreground">Ask {view.org_name} for the PDF of this certificate.</p>)}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            {view.status === "active" && (
              <section aria-labelledby="share-heading" className="space-y-3 border-t pt-5">
                <h2 id="share-heading" className="font-bold">Share it</h2>
                <RecipientShare token={token} makePdf={view.config ? makePdf : undefined} color={view.config?.organizationColor} showQertiva={view.show_qertiva !== false} language={view.language} ownCaption={view.share_caption}
                  certificate={{
                    title: view.title, issuer: view.org_name, issuedAt: view.issued_at, code: view.serial_number,
                    link: certificateShareLink(verifyOrigin(), view.verification_token),
                  }} />
                <p className="text-xs text-muted-foreground">Sharing uses the public verification page. This page stays private to you.</p>
              </section>
            )}
            <Link to={`/verify/${view.verification_token}`} className="inline-block text-sm font-semibold text-primary underline-offset-2 hover:underline">Open the verification page</Link>
            {valid && <WrongDetails token={token} issuer={view.org_name} currentName={view.recipient_name} />}
            {view.show_qertiva !== false && <p className="text-center text-xs text-muted-foreground">Issued with <Link to="/" className="font-semibold underline-offset-2 hover:underline">Qertiva</Link></p>}
          </div>
        )}
    </PublicLayout>
  );
};

function WrongDetails({ token, issuer, currentName }: { token: string; issuer: string; currentName: string }) {
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");

  async function send(event: FormEvent) {
    event.preventDefault();
    setState("sending");
    setError("");
    const { error: failure } = await supabase.rpc("request_correction", { _token: token, _name: name, _message: message });
    if (failure) setError(errorMessage(failure, "Could not send your message. Try again."));
    else { setMessage(""); setName(""); }
    setState(failure ? "idle" : "sent");
  }

  return (
    <details className="border-t pt-5">
      <summary className="cursor-pointer text-sm font-bold">Is something wrong on this certificate?</summary>
      {state === "sent" ? <p role="status" className="mt-3 text-sm text-muted-foreground">Sent to {issuer}. They will approve or decline it. If they approve, this same page and QR code will show the change.</p> : (
        <form className="mt-3 space-y-2" onSubmit={(event) => void send(event)}>
          <Label htmlFor="correct-name">Correct spelling of your name</Label>
          <Input id="correct-name" maxLength={200} value={name} placeholder={currentName} autoComplete="name" onChange={(event) => setName(event.target.value)} />
          <Label htmlFor="wrong-details">Anything else for {issuer}</Label>
          <Textarea id="wrong-details" maxLength={500} value={message}
            onChange={(event) => setMessage(event.target.value)} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" variant="outline" disabled={state === "sending" || !(message.trim() || name.trim())}>{state === "sending" ? "Sending…" : "Send to the issuer"}</Button>
        </form>
      )}
    </details>
  );
}

export default RecipientCertificate;
