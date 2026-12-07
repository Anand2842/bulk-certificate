import { useState, useEffect, useCallback } from "react";
import { useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PublicLayout } from "@/components/PublicLayout";
import { ShieldCheck, Search, CheckCircle, XCircle, AlertTriangle, Clock, WifiOff, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

interface CertificateResult {
  id: string;
  serial_number: string;
  recipient_name: string;
  recipient_data: Record<string, string>;
  status: string;
  issued_at: string;
  organization_id: string;
}

interface OrgBranding {
  org_name: string;
  org_logo_url: string | null;
  verification_fields?: string[];
}

type CertificateLookup = Database["public"]["Functions"]["verify_certificate_by_token"]["Returns"][number] & {
  branding?: OrgBranding;
};

const Verify = () => {
  const { id: tokenFromUrl } = useParams<{ id: string }>();
  const [query, setQuery] = useState(tokenFromUrl || "");
  const [certificate, setCertificate] = useState<CertificateResult | null>(null);
  const [branding, setBranding] = useState<OrgBranding | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "found" | "not-found" | "network-error">("idle");

  const handleVerify = useCallback(async (token: string) => {
    if (!token) return;
    setStatus("loading");
    setBranding(null);

    if (/^print-/i.test(token)) {
      try {
        const { data, error } = await supabase.rpc("verify_print_certificate", {
          _token: /^print-[a-f0-9]{8}-/i.test(token) ? token.toLowerCase() : token.toUpperCase(),
        });
        if (error) throw error;
        const result = data as unknown as (CertificateResult & { branding: OrgBranding }) | null;
        setCertificate(result);
        setBranding(result?.branding ?? null);
        setStatus(result ? "found" : "not-found");
      } catch {
        setCertificate(null);
        setStatus("network-error");
      }
      return;
    }

    let cert: CertificateLookup | null = null;
    let usedFallback = false;
    let primaryNetworkFailed = false;
    let fallbackNetworkFailed = false;
    let primaryReturnedNotFound = false;

    try {
      const { data, error } = await supabase.rpc("verify_certificate_by_token", {
        _token: token,
      });

      if (error) {
        // Distinguish "no rows" from real failure. Supabase RPC returns empty array for no match.
        primaryNetworkFailed = true;
      } else {
        const result = Array.isArray(data) ? data[0] : data;
        if (result) {
          cert = result;
        } else {
          primaryReturnedNotFound = true;
        }
      }
    } catch {
      primaryNetworkFailed = true;
    }

    // Static fallback: try GitHub-hosted manifest
    if (!cert) {
      try {
        const fallbackUrl = `${window.location.origin}/certificates-manifest.json`;
        const res = await fetch(fallbackUrl, { signal: AbortSignal.timeout(5000) });
        if (res.ok) {
          const manifest = await res.json() as (CertificateLookup & { verification_token: string })[];
          const match = Array.isArray(manifest)
            ? manifest.find((c) => c.verification_token === token)
            : null;
          if (match) {
            cert = match;
            usedFallback = true;
          }
        } else {
          fallbackNetworkFailed = true;
        }
      } catch {
        fallbackNetworkFailed = true;
      }
    }

    if (!cert) {
      // If primary confirmed "not found" OR fallback succeeded but had no match, it's truly invalid.
      // Otherwise both lookups failed due to network — show network error.
      const trulyNotFound = primaryReturnedNotFound && !fallbackNetworkFailed;
      const allNetworkFailed = primaryNetworkFailed && fallbackNetworkFailed;
      setStatus(allNetworkFailed && !trulyNotFound ? "network-error" : "not-found");
      setCertificate(null);
      setBranding(null);
      return;
    }

    setCertificate(cert as CertificateResult);

    // Get org branding (skip if using fallback — branding may be embedded)
    if (!usedFallback) {
      try {
        const { data: brandingData, error: brandingError } = await supabase.rpc("get_org_branding_for_certificate", {
          _cert_id: cert.id,
        });
        if (brandingError) {
          console.error("Branding fetch error:", brandingError);
        }
        const b = Array.isArray(brandingData) ? brandingData[0] : brandingData;
        if (b) setBranding(b as OrgBranding);
        else console.warn("No branding returned for cert", cert.id);
      } catch (e) {
        console.error("Branding fetch exception:", e);
      }

      // Log verification
      void supabase.rpc("log_certificate_verification", {
        _token: token,
        _user_agent: navigator.userAgent,
      }).then(() => {});
    } else if (cert.branding) {
      setBranding(cert.branding as OrgBranding);
    }

    setStatus("found");
  }, []);

  useEffect(() => {
    if (tokenFromUrl) {
      setQuery(tokenFromUrl);
      handleVerify(tokenFromUrl);
    }
  }, [tokenFromUrl, handleVerify]);

  const recipientData = certificate?.recipient_data as Record<string, string> | undefined;
  const isRevoked = certificate?.status === "revoked";
  const isActive = certificate?.status === "active";

  // Strict whitelist: if verification_fields exists (even empty), it is authoritative.
  // null/undefined → legacy fallback (show all non-PII).
  // Matching is normalized (lowercase, non-alphanum → _) so a whitelist entry saved
  // as either the canonical field_key ("date_of_issue") or a human label
  // ("Date of Issue") resolves against a recipient_data key stored in either form.
  const toKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const whitelist = branding?.verification_fields;
  const visibleFields: [string, string][] = (() => {
    if (!recipientData) return [];
    const entries = Object.entries(recipientData);
    const skipPII = (k: string) => ["name", "email", "recipient_name", "recipient_email"].includes(k.toLowerCase());
    if (Array.isArray(whitelist)) {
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

  return (
    <PublicLayout>
      <Helmet>
        <title>{branding?.org_name ? `${branding.org_name} · Verify Certificate` : "Verify Certificate · CertifyPro"}</title>
        {logoUrl && <link rel="icon" href={logoUrl} />}
      </Helmet>
      <div className="space-y-5">
        <div>
          <span className="mb-4 grid size-12 place-items-center rounded-xl bg-secondary text-primary">
            {logoUrl ? <img src={logoUrl} alt={displayName} className="size-9 rounded object-contain" /> : <ShieldCheck />}
          </span>
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Verify certificate</h1>
          <p className="mt-2 text-sm text-muted-foreground">Enter a certificate ID or open the link from its QR code.</p>
        </div>
        <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void handleVerify(query.trim()); }}>
          <Label htmlFor="verify-query">Certificate ID or verification code</Label>
          <div className="flex flex-wrap items-center gap-2">
            <Input id="verify-query" className="min-w-0 flex-1" value={query} required onChange={(event) => {
              setQuery(event.target.value);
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
            <VerifiedCard
              certificate={certificate}
              displayName={displayName}
              visibleFields={visibleFields}
            />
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

          {/* 📡 Network error */}
          {status === "network-error" && <NetworkErrorCard onRetry={() => handleVerify(query.trim())} />}

        </div>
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
  <div className="rounded-xl border border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950/30 p-6 animate-fade-up">
    <div className="flex flex-col items-center mb-5">
      <div className="h-14 w-14 rounded-full bg-green-100 dark:bg-green-900/50 flex items-center justify-center mb-3">
        <CheckCircle className="h-8 w-8 text-green-600 dark:text-green-400" />
      </div>
      <h3 className="font-heading text-lg font-bold text-green-700 dark:text-green-400">
        Certificate Verified
      </h3>
    </div>
    <div className="space-y-0 text-sm">
      {certificate.recipient_name && <Row label="Holder" value={certificate.recipient_name} />}
      <Row label="Issued by" value={displayName} />
      <Row
        label="Issue Date"
        value={new Date(certificate.issued_at).toLocaleDateString("en-US", {
          year: "numeric",
          month: "long",
          day: "numeric",
        })}
      />
      <Row label="ID" value={certificate.serial_number} />
      {visibleFields.map(([key, val]) => (
        <Row
          key={key}
          label={key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
          value={String(val)}
        />
      ))}
      <div className="flex justify-between py-2.5">
        <span className="text-muted-foreground">Status</span>
        <span className="inline-flex items-center gap-1 font-medium text-green-600 dark:text-green-400">
          <CheckCircle className="h-3.5 w-3.5" />
          Active
        </span>
      </div>
    </div>
  </div>
);

const RevokedCard = ({ certificate, displayName }: { certificate: CertificateResult; displayName: string }) => (
  <div className="rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30 p-6 animate-fade-up">
    <div className="flex flex-col items-center mb-5">
      <div className="h-14 w-14 rounded-full bg-amber-100 dark:bg-amber-900/50 flex items-center justify-center mb-3">
        <AlertTriangle className="h-8 w-8 text-amber-600 dark:text-amber-400" />
      </div>
      <h3 className="font-heading text-lg font-bold text-amber-700 dark:text-amber-400">
        Certificate Revoked
      </h3>
    </div>
    <div className="space-y-0 text-sm">
      {certificate.recipient_name && <Row label="Holder" value={certificate.recipient_name} />}
      <Row label="Issued by" value={displayName} />
      <Row label="ID" value={certificate.serial_number} />
      <div className="flex justify-between py-2.5">
        <span className="text-muted-foreground">Status</span>
        <span className="inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400">
          <XCircle className="h-3.5 w-3.5" />
          Revoked
        </span>
      </div>
    </div>
  </div>
);

const OtherStatusCard = ({ certificate, displayName }: { certificate: CertificateResult; displayName: string }) => (
  <div className="rounded-xl border border-border bg-card p-6 animate-fade-up">
    <div className="flex flex-col items-center mb-5">
      <div className="h-14 w-14 rounded-full bg-muted flex items-center justify-center mb-3">
        <Clock className="h-8 w-8 text-muted-foreground" />
      </div>
      <h3 className="font-heading text-lg font-bold text-foreground capitalize">
        Certificate {certificate.status}
      </h3>
    </div>
    <div className="space-y-0 text-sm">
      {certificate.recipient_name && <Row label="Holder" value={certificate.recipient_name} />}
      <Row label="Issued by" value={displayName} />
      <Row label="ID" value={certificate.serial_number} />
    </div>
  </div>
);

const NotFoundCard = () => (
  <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-6 animate-fade-up">
    <div className="flex flex-col items-center">
      <div className="h-14 w-14 rounded-full bg-destructive/10 flex items-center justify-center mb-3">
        <XCircle className="h-8 w-8 text-destructive" />
      </div>
      <h2 className="font-heading text-lg font-bold text-foreground">Certificate not found</h2>
      <p className="mt-2 text-sm text-muted-foreground text-center">
        Check the certificate ID or scan the QR code again.
      </p>
    </div>
  </div>
);

const NetworkErrorCard = ({ onRetry }: { onRetry: () => void }) => (
  <div className="rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30 p-6 animate-fade-up">
    <div className="flex flex-col items-center">
      <div className="h-14 w-14 rounded-full bg-amber-100 dark:bg-amber-900/50 flex items-center justify-center mb-3">
        <WifiOff className="h-8 w-8 text-amber-600 dark:text-amber-400" />
      </div>
      <h3 className="font-heading text-lg font-bold text-foreground">Connection Problem</h3>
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
