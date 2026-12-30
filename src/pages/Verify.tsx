import { useState, useEffect, useCallback, useRef } from "react";
import { Link, useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LinkedInShare } from "@/components/LinkedInShare";
import { IssuerBrand, PublicLayout } from "@/components/PublicLayout";
import { ArrowUpRight, ShieldCheck, Search, CheckCircle, XCircle, AlertTriangle, Clock, WifiOff, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { certificateShareLink, verifyOrigin } from "@/lib/verify-link";
import { brandTextOn, isBrandColor, verificationCtaUrl, type IssuerProfile } from "@/lib/certificate-brand";

interface CertificateResult {
  id: string;
  serial_number: string;
  recipient_name: string;
  recipient_data: Record<string, string>;
  status: string;
  issued_at: string;
  valid_until?: string | null;
  organization_id: string;
}

interface OrgBranding {
  org_name: string;
  org_logo_url: string | null;
  verification_fields?: string[];
  show_qertiva?: boolean;
}

type DigitalVerification = Database["public"]["Functions"]["get_certificate_verification_page"]["Returns"][number];

const toKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const lifecycleRefreshMs = 30_000;
const longDate = (value: string) => new Date(value).toLocaleDateString("en-GB", { year: "numeric", month: "long", day: "numeric" });
const failure = (error: unknown) => (error as { code?: string } | null)?.code === "PT429" ? "too-many" as const : "network-error" as const;
const logScan = (token: string) => {
  void supabase.rpc("log_certificate_verification", { _token: token, _user_agent: navigator.userAgent }).then(() => {});
};

const Verify = () => {
  const { id: tokenFromUrl } = useParams<{ id: string }>();
  const [query, setQuery] = useState(tokenFromUrl || "");
  const [certificate, setCertificate] = useState<CertificateResult | null>(null);
  const [branding, setBranding] = useState<OrgBranding | null>(null);
  const [issuerProfile, setIssuerProfile] = useState<(IssuerProfile & { token: string }) | null>(null);
  const [liveToken, setLiveToken] = useState<string | null>(null);
  const lookup = useRef(0);
  const [status, setStatus] = useState<"idle" | "loading" | "found" | "not-found" | "network-error" | "too-many">("idle");
  const invalidateLookup = useCallback(() => { lookup.current++; }, []);

  const showDigitalResult = useCallback((result: DigitalVerification | undefined, token: string) => {
    setCertificate(result ? result as CertificateResult : null);
    setBranding(result ?? null);
    setIssuerProfile(result ? { ...result, token } : null);
    setStatus(result ? "found" : "not-found");
    setLiveToken(result ? token : null);
  }, []);

  const handleVerify = useCallback(async (code: string) => {
    const trimmed = code.trim();
    const token = /^(qrt|cert)-/i.test(trimmed) ? trimmed.toUpperCase() : trimmed;
    if (!token) return;
    const request = ++lookup.current;
    setStatus("loading");
    setBranding(null);
    setIssuerProfile(null);
    setLiveToken(null);

    if (/^print-/i.test(token)) {
      const printToken = /^print-[a-f0-9]{8}-/i.test(token) ? token.toLowerCase() : token.toUpperCase();
      try {
        const { data, error } = await supabase.rpc("verify_print_certificate", { _token: printToken });
        if (error) throw error;
        if (request !== lookup.current) return;
        const result = data as unknown as (CertificateResult & { branding: OrgBranding; show_qertiva: boolean }) | null;
        setCertificate(result);
        setBranding(result && { ...result.branding, show_qertiva: result.show_qertiva });
        setStatus(result ? "found" : "not-found");
        logScan(printToken);
      } catch (error) {
        if (request !== lookup.current) return;
        setCertificate(null);
        setStatus(failure(error));
      }
      return;
    }

    try {
      const { data, error } = await supabase.rpc("get_certificate_verification_page", { _token: token });
      if (error) throw error;
      if (request !== lookup.current) return;
      const result = data?.[0];
      showDigitalResult(result, token);
      logScan(token);
    } catch (error) {
      // A cached active result could outlive a revoke, expiry, or reissue.
      if (request !== lookup.current) return;
      setStatus(failure(error));
      setCertificate(null);
    }
  }, [showDigitalResult]);

  useEffect(() => {
    if (!liveToken) return;
    const request = lookup.current;
    let active = true;
    let inFlight: AbortController | undefined;

    async function refresh() {
      if (document.visibilityState !== "visible" || inFlight || request !== lookup.current) return;
      const controller = new AbortController();
      inFlight = controller;
      const timeout = window.setTimeout(() => controller.abort(), 8_000);
      try {
        const { data, error } = await supabase.rpc("get_certificate_verification_page", { _token: liveToken })
          .abortSignal(controller.signal);
        if (error) throw error;
        if (active && request === lookup.current) showDigitalResult(data?.[0], liveToken);
      } catch {
        if (!active || request !== lookup.current) return;
        setStatus("network-error");
        setCertificate(null);
        setBranding(null);
        setIssuerProfile(null);
      } finally {
        window.clearTimeout(timeout);
        inFlight = undefined;
      }
    }

    const timer = window.setInterval(() => void refresh(), lifecycleRefreshMs);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      active = false;
      inFlight?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [liveToken, showDigitalResult]);

  useEffect(() => {
    if (tokenFromUrl) {
      setQuery(tokenFromUrl);
      void handleVerify(tokenFromUrl);
    } else {
      setQuery("");
      setCertificate(null);
      setBranding(null);
      setIssuerProfile(null);
      setLiveToken(null);
      setStatus("idle");
    }
    return invalidateLookup;
  }, [tokenFromUrl, handleVerify, invalidateLookup]);

  const recipientData = certificate?.recipient_data as Record<string, string> | undefined;
  const isRevoked = certificate?.status === "revoked";
  const isActive = certificate?.status === "active";

  // The digital RPC filters data by exact field key. Preserve the published order.
  // Legacy lookup payloads can use human-readable field labels.
  const whitelist = branding?.verification_fields;
  const visibleFields: [string, string][] = (() => {
    if (!recipientData) return [];
    const entries = Object.entries(recipientData);
    const skipPII = (k: string) => ["name", "email", "recipient_name", "recipient_email"].includes(k.toLowerCase());
    if (Array.isArray(whitelist)) {
      if (issuerProfile) {
        return [...new Set(whitelist)].flatMap((key) =>
          Object.prototype.hasOwnProperty.call(recipientData, key) ? [[key, recipientData[key]] as [string, string]] : []
        );
      }
      const result: [string, string][] = [];
      const unresolved: string[] = [];
      for (const w of whitelist) {
        const wKey = toKey(w);
        const match = entries.find(([k]) => toKey(k) === wKey);
        if (match) result.push(match);
        else unresolved.push(w);
      }
      if (unresolved.length > 0) {
        // Surface the mismatch so we can debug user reports of "field missing on QR scan"
        console.warn(
          "[Verify] Whitelist entries did not resolve against recipient_data:",
          { unresolved, availableKeys: entries.map(([k]) => k) },
        );
      }
      return result;
    }
    return entries.filter(([k]) => !skipPII(k));
  })();

  const displayName = branding?.org_name || "Certificate Verification";
  const logoUrl = branding?.org_logo_url;
  const primary = isBrandColor(issuerProfile?.brand_primary_color) ? issuerProfile.brand_primary_color : null;
  const accent = isBrandColor(issuerProfile?.brand_accent_color) ? issuerProfile.brand_accent_color : primary;
  const cta = verificationCtaUrl(issuerProfile?.verification_cta_url);
  const issuerOnly = status === "found" && branding?.show_qertiva === false;
  // Until a scanned code has been looked up, it is not known whose name belongs in the header.
  const opening = Boolean(tokenFromUrl) && (status === "idle" || status === "loading");

  return (
    <PublicLayout brand={issuerOnly ? <IssuerBrand name={displayName} logo={logoUrl} /> : opening ? <span /> : undefined}>
      <Helmet>
        <title>{branding?.org_name ? `${branding.org_name} · Verify a certificate` : opening ? "Verify a certificate" : "Verify a certificate · Qertiva"}</title>
        {(logoUrl || issuerOnly) && <link rel="icon" href={logoUrl || "data:,"} />}
      </Helmet>
      <div className="space-y-5">
        <div>
          <span className="mb-4 grid size-12 place-items-center rounded-xl bg-secondary text-primary"
            style={primary ? { backgroundColor: primary, color: brandTextOn(primary) } : undefined}>
            {logoUrl ? <img src={logoUrl} alt={displayName} className="size-9 rounded object-contain" /> : <ShieldCheck />}
          </span>
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Verify a certificate</h1>
          <p className="mt-2 text-sm text-muted-foreground">Enter the code number, or scan the QR code on the certificate.</p>
        </div>
        <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void handleVerify(query.trim()); }}>
          <Label htmlFor="verify-query">Code number or verification code</Label>
          <div className="flex flex-wrap items-center gap-2">
            <Input id="verify-query" className="min-w-0 flex-1" value={query} required onChange={(event) => {
              invalidateLookup();
              setQuery(event.target.value);
              setBranding(null);
              setIssuerProfile(null);
              setLiveToken(null);
              if (status !== "idle") setStatus("idle");
            }} />
            <Button type="submit" disabled={status === "loading"}>
              {status === "loading" ? <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <Search />}
              Verify
            </Button>
          </div>
        </form>
        <div aria-live="polite" aria-busy={status === "loading"}>
          {/* ✅ Verified */}
          {status === "found" && certificate && isActive && (
            <div className="space-y-4">
              <VerifiedCard certificate={certificate} displayName={displayName} visibleFields={visibleFields} />
              <details className="rounded-xl border p-4">
                <summary className="cursor-pointer text-sm font-bold">Is this your certificate? Add it to LinkedIn</summary>
                <div className="pt-3">
                  <LinkedInShare certificate={{
                    title: recipientData?.certificate_title, issuer: displayName, issuedAt: certificate.issued_at,
                    code: certificate.serial_number, link: certificateShareLink(verifyOrigin(), liveToken ?? certificate.serial_number),
                  }} />
                </div>
              </details>
              {issuerProfile && (issuerProfile.verification_description || cta) && (
                <section aria-label={displayName} className="space-y-3 rounded-xl border border-l-4 p-4"
                  style={primary ? { borderLeftColor: primary } : undefined}>
                  <h2 className="font-bold">{displayName}</h2>
                  {issuerProfile.verification_description && (
                    <p className="whitespace-pre-line break-words text-sm text-muted-foreground">{issuerProfile.verification_description}</p>
                  )}
                  {cta && issuerProfile.verification_cta_label && (
                    <Button asChild>
                      <a href={cta} target="_blank" rel="noopener noreferrer"
                        style={accent ? { backgroundColor: accent, color: brandTextOn(accent) } : undefined}
                        onClick={() => { void supabase.rpc("log_certificate_verification_cta", { _token: issuerProfile.token }).then(() => {}); }}>
                        {issuerProfile.verification_cta_label} <ArrowUpRight aria-hidden="true" />
                      </a>
                    </Button>
                  )}
                </section>
              )}
            </div>
          )}

          {/* ⚠️ Revoked */}
          {status === "found" && certificate && isRevoked && (
            <RevokedCard certificate={certificate} displayName={displayName} />
          )}

          {/* Found but other status */}
          {status === "found" && certificate && !isActive && !isRevoked && (
            <OtherStatusCard certificate={certificate} displayName={displayName} />
          )}

          {/* ❌ Not found */}
          {status === "not-found" && <NotFoundCard />}

          {status === "too-many" && <TooManyCard />}

          {/* 📡 Network error */}
          {status === "network-error" && <NetworkErrorCard onRetry={() => handleVerify(query.trim())} />}

        </div>
        {status === "found" && (
          <p className="text-center text-xs text-muted-foreground">Is something wrong on this certificate? Only {displayName} can change it, so please ask them.</p>
        )}
        {status === "found" && !issuerOnly && (
          <p className="text-center text-xs text-muted-foreground">Verified by <Link to="/" className="font-semibold underline-offset-2 hover:underline">Qertiva</Link></p>
        )}
      </div>
    </PublicLayout>
  );
};

/* ─── Sub-components ──────────────────────────── */

const Row = ({ label, value }: { label: string; value: string }) => (
  <div className="flex justify-between py-2.5 border-b border-border last:border-0">
    <span className="text-muted-foreground">{label}</span>
    <span className="font-medium text-foreground text-right max-w-[60%] break-words">{value}</span>
  </div>
);

const VerifiedCard = ({
  certificate,
  displayName,
  visibleFields,
}: {
  certificate: CertificateResult;
  displayName: string;
  visibleFields: [string, string][];
}) => (
  <div className="rounded-[20px] border border-success/25 bg-card p-6 animate-fade-up">
    <div className="flex flex-col items-center mb-5">
      <div className="h-14 w-14 rounded-full bg-success-soft flex items-center justify-center mb-3">
        <CheckCircle className="h-8 w-8 text-success" />
      </div>
      <h3 className="font-heading text-2xl font-bold text-success">Verified genuine</h3>
      <p className="mt-1 text-sm text-muted-foreground">This certificate is genuine.</p>
    </div>
    <div className="space-y-0 text-sm">
      {certificate.recipient_name && <Row label="Issued to" value={certificate.recipient_name} />}
      <Row label="Issued by" value={displayName} />
      <Row
        label="Issued on"
        value={longDate(certificate.issued_at)}
      />
      {certificate.valid_until && <Row label="Valid until" value={longDate(certificate.valid_until)} />}
      <Row label="Code number" value={certificate.serial_number} />
      {visibleFields.map(([key, val]) => (
        <Row
          key={key}
          label={key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
          value={String(val)}
        />
      ))}
      <div className="flex justify-between py-2.5">
        <span className="text-muted-foreground">Status</span>
        <span className="inline-flex items-center gap-1 font-medium text-success">
          <CheckCircle className="h-3.5 w-3.5" />
          Active
        </span>
      </div>
    </div>
  </div>
);

const RevokedCard = ({ certificate, displayName }: { certificate: CertificateResult; displayName: string }) => (
  <div className="rounded-[20px] border border-warning/25 bg-card p-6 animate-fade-up">
    <div className="flex flex-col items-center mb-5">
      <div className="h-14 w-14 rounded-full bg-warning-soft flex items-center justify-center mb-3">
        <AlertTriangle className="h-8 w-8 text-warning" />
      </div>
      <h3 className="font-heading text-2xl font-bold text-warning">Certificate revoked</h3>
      <p className="mt-1 text-sm text-muted-foreground">The issuer has withdrawn this certificate.</p>
    </div>
    <div className="space-y-0 text-sm">
      {certificate.recipient_name && <Row label="Issued to" value={certificate.recipient_name} />}
      <Row label="Issued by" value={displayName} />
      <Row label="Issued on" value={longDate(certificate.issued_at)} />
      <Row label="Code number" value={certificate.serial_number} />
      <div className="flex justify-between py-2.5">
        <span className="text-muted-foreground">Status</span>
        <span className="inline-flex items-center gap-1 font-medium text-warning">
          <XCircle className="h-3.5 w-3.5" />
          Revoked
        </span>
      </div>
    </div>
  </div>
);

const OtherStatusCard = ({ certificate, displayName }: { certificate: CertificateResult; displayName: string }) => (
  <div className="rounded-[20px] border border-warning/25 bg-card p-6 animate-fade-up">
    <div className="flex flex-col items-center mb-5">
      <div className="h-14 w-14 rounded-full bg-warning-soft flex items-center justify-center mb-3">
        <Clock className="h-8 w-8 text-warning" />
      </div>
      <h3 className="font-heading text-2xl font-bold text-warning">
        {certificate.status === "expired" || certificate.status === "ended" ? "Validity ended" : `Certificate ${certificate.status}`}
      </h3>
    </div>
    <div className="space-y-0 text-sm">
      {certificate.recipient_name && <Row label="Issued to" value={certificate.recipient_name} />}
      <Row label="Issued by" value={displayName} />
      <Row label="Issued on" value={longDate(certificate.issued_at)} />
      {certificate.status === "ended" && certificate.valid_until && <Row label="Valid until" value={longDate(certificate.valid_until)} />}
      <Row label="Code number" value={certificate.serial_number} />
      {certificate.status === "reissued" && <p className="pt-3 text-muted-foreground">This certificate was replaced. Ask the issuer for the current certificate.</p>}
      {(certificate.status === "expired" || certificate.status === "ended") && <p className="pt-3 text-muted-foreground">This certificate was genuine. Its validity has ended. The record remains with the issuer.</p>}
    </div>
  </div>
);

const NotFoundCard = () => (
  <div className="rounded-[20px] border border-destructive/25 bg-card p-6 animate-fade-up">
    <div className="flex flex-col items-center">
      <div className="h-14 w-14 rounded-full bg-destructive-soft flex items-center justify-center mb-3">
        <XCircle className="h-8 w-8 text-destructive" />
      </div>
      <h2 className="font-heading text-2xl font-bold text-destructive">We cannot verify this certificate</h2>
      <p className="mt-2 text-sm text-muted-foreground text-center">
        This code does not match a Qertiva record. Check the code and scan again, or ask the issuer to confirm the certificate directly.
      </p>
    </div>
  </div>
);

const TooManyCard = () => (
  <div className="rounded-[20px] border border-warning/25 bg-card p-6 animate-fade-up">
    <div className="flex flex-col items-center">
      <div className="h-14 w-14 rounded-full bg-warning-soft flex items-center justify-center mb-3">
        <Clock className="h-8 w-8 text-warning" />
      </div>
      <h2 className="text-center font-heading text-2xl font-bold text-warning">Too many codes tried</h2>
      <p className="mt-2 text-sm text-muted-foreground text-center">
        Many codes from this connection did not match a record. Wait ten minutes, or scan the QR code on the certificate, which still works.
      </p>
    </div>
  </div>
);

const NetworkErrorCard = ({ onRetry }: { onRetry: () => void }) => (
  <div className="rounded-[20px] border border-warning/25 bg-card p-6 animate-fade-up">
    <div className="flex flex-col items-center">
      <div className="h-14 w-14 rounded-full bg-warning-soft flex items-center justify-center mb-3">
        <WifiOff className="h-8 w-8 text-warning" />
      </div>
      <h3 className="font-heading text-lg font-bold text-foreground">Connection problem</h3>
      <p className="mt-2 text-sm text-muted-foreground text-center">
        Check your connection and try again.
      </p>
      <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}>
        <RefreshCw className="h-3.5 w-3.5" />
        Retry
      </Button>
    </div>
  </div>
);

export default Verify;
