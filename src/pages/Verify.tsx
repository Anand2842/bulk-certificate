import { lazy, Suspense, useState, useEffect, useLayoutEffect, useCallback, useRef, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import ErrorBoundary from "@/components/ErrorBoundary";
import { LinkedInShare } from "@/components/LinkedInShare";
import { IssuerBrand, PublicLayout } from "@/components/PublicLayout";
import { ArrowUpRight, ShieldCheck, Search, CheckCircle, XCircle, AlertTriangle, Clock, WifiOff, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { logScan } from "@/lib/scan-log";
import { lookupCode } from "@/lib/verdict";
import { fillText, languageDate, shownLanguage, verifyText, type LanguageCode, type VerifyText } from "@/lib/verify-languages";
import { certificateShareLink, verifyOrigin } from "@/lib/verify-link";
import { brandTextOn, isBrandColor, verificationCtaUrl, type IssuerProfile } from "@/lib/certificate-brand";

const ScanOffer = lazy(() => import("@/components/ScanOffer"));

interface CertificateResult {
  id: string;
  serial_number: string;
  recipient_name: string;
  recipient_data: Record<string, string>;
  status: string;
  issued_at: string;
  valid_until?: string | null;
  organization_id: string;
  language?: string | null;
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
const TOO_MANY = new Error("Too many typed codes");
const failure = (error: unknown) => error === TOO_MANY ? "too-many" as const : "network-error" as const;
/** After too many wrong typed codes the reply is a 429 with nothing in it, which must not be shown as "no record". */
const check = (error: unknown, httpStatus: number) => {
  if (httpStatus === 429) throw TOO_MANY;
  if (error) throw error;
};

const Verify = () => {
  const { id: tokenFromUrl } = useParams<{ id: string }>();
  const [query, setQuery] = useState(tokenFromUrl || "");
  const [certificate, setCertificate] = useState<CertificateResult | null>(null);
  const [branding, setBranding] = useState<OrgBranding | null>(null);
  const [issuerProfile, setIssuerProfile] = useState<(Omit<IssuerProfile, "share_caption"> & { token: string }) | null>(null);
  const [liveToken, setLiveToken] = useState<string | null>(null);
  const lookup = useRef(0);
  const counted = useRef("");
  const [status, setStatus] = useState<"idle" | "loading" | "found" | "not-found" | "network-error" | "too-many">(tokenFromUrl ? "loading" : "idle");
  const invalidateLookup = useCallback(() => { lookup.current++; }, []);

  /** One opened result is one check. Pressing Verify again, or typing the number of the certificate just scanned, adds nothing. */
  const countOnce = useCallback((result: { id: string } | null | undefined, token: string, typed: boolean) => {
    const subject = result?.id ?? token;
    if (counted.current === subject) return;
    counted.current = subject;
    void logScan(token, typed);
  }, []);

  const showDigitalResult = useCallback((result: DigitalVerification | undefined, token: string) => {
    setCertificate(result ? result as CertificateResult : null);
    setBranding(result ?? null);
    setIssuerProfile(result ? { ...result, token } : null);
    setStatus(result ? "found" : "not-found");
    setLiveToken(result ? token : null);
  }, []);

  const handleVerify = useCallback(async (code: string, typed = false) => {
    const token = lookupCode(code);
    if (!token) return;
    const request = ++lookup.current;
    setStatus("loading");
    setBranding(null);
    setIssuerProfile(null);
    setLiveToken(null);

    if (/^print-/i.test(token)) {
      const printToken = /^print-[a-f0-9]{8}-/i.test(token) ? token.toLowerCase() : token.toUpperCase();
      try {
        const { data, error, status: httpStatus } = await supabase.rpc("verify_print_certificate", { _token: printToken });
        check(error, httpStatus);
        if (request !== lookup.current) return;
        const result = data as unknown as (CertificateResult & { branding: OrgBranding; show_qertiva: boolean }) | null;
        setCertificate(result);
        setBranding(result && { ...result.branding, show_qertiva: result.show_qertiva });
        setStatus(result ? "found" : "not-found");
        countOnce(result, printToken, typed);
      } catch (error) {
        if (request !== lookup.current) return;
        setCertificate(null);
        setStatus(failure(error));
      }
      return;
    }

    try {
      // The page may already be looking this code up. See src/early-verify.ts.
      const early = window.earlyLookup?.token === token ? window.earlyLookup.answer : undefined;
      const { data, error, status: httpStatus } = await (early ?? supabase.rpc("get_certificate_verification_page", { _token: token }));
      window.earlyLookup = undefined;
      check(error, httpStatus);
      if (request !== lookup.current) return;
      const result = data?.[0];
      showDigitalResult(result, token);
      countOnce(result, token, typed);
    } catch (error) {
      // A cached active result could outlive a revoke, expiry, or reissue.
      if (request !== lookup.current) return;
      setStatus(failure(error));
      setCertificate(null);
    }
  }, [showDigitalResult, countOnce]);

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
        const { data, error, status: httpStatus } = await supabase.rpc("get_certificate_verification_page", { _token: liveToken })
          .abortSignal(controller.signal);
        check(error, httpStatus);
        if (active && request === lookup.current) showDigitalResult(data?.[0], liveToken);
      } catch (error) {
        if (!active || request !== lookup.current) return;
        setStatus(failure(error));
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

  // The full page has its result, so the quick answer shown before it can go.
  useLayoutEffect(() => { if (status !== "idle" && status !== "loading") document.getElementById("early-verify")?.remove(); }, [status]);

  const recipientData = certificate?.recipient_data as Record<string, string> | undefined;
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

  // A found certificate decides the language. Until then it is the visitor's own, where Qertiva has it.
  const language = shownLanguage(certificate ? certificate.language : navigator.language?.split("-")[0]);
  const text = verifyText(language);
  const displayName = branding?.org_name || text.pageTitle;
  const logoUrl = branding?.org_logo_url;
  const primary = isBrandColor(issuerProfile?.brand_primary_color) ? issuerProfile.brand_primary_color : null;
  const accent = isBrandColor(issuerProfile?.brand_accent_color) ? issuerProfile.brand_accent_color : primary;
  const cta = verificationCtaUrl(issuerProfile?.verification_cta_url);
  const issuerOnly = status === "found" && branding?.show_qertiva === false;
  // Until a scanned code has been looked up, it is not known whose name belongs in the header.
  const opening = Boolean(tokenFromUrl) && (status === "idle" || status === "loading");
  const answering = status !== "idle";
  const mark = logoUrl || primary ? (
    <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-md bg-secondary text-xs font-bold text-primary"
      style={primary ? { backgroundColor: primary, color: brandTextOn(primary) } : undefined}>
      {logoUrl ? <img src={logoUrl} alt="" className="size-5 rounded object-contain" /> : [...displayName][0]}
    </span>
  ) : undefined;

  return (
    <PublicLayout verifyLabel={text.pageTitle} brand={issuerOnly ? <IssuerBrand name={displayName} logo={logoUrl} /> : opening ? <span /> : undefined}>
      <Helmet>
        <html lang={language === "en" ? "en-GB" : language} />
        <title>{branding?.org_name ? `${branding.org_name} · ${text.pageTitle}` : opening ? text.pageTitle : `${text.pageTitle} · Qertiva`}</title>
        {(logoUrl || issuerOnly) && <link rel="icon" href={logoUrl || "data:,"} />}
      </Helmet>
      <div>
        {/* The answer always comes first. Once there is one, the heading is only for screen readers, and the form moves below it. */}
        <div className={answering ? "sr-only" : "mb-5"}>
          {!answering && <span className="mb-4 grid size-12 place-items-center rounded-xl bg-secondary text-primary"><ShieldCheck /></span>}
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">{text.pageTitle}</h1>
          {!answering && <p className="mt-2 text-sm text-muted-foreground">{text.intro}</p>}
        </div>
        <div aria-live="polite" aria-busy={status === "loading"}>
          {/* Holds the place of the answer, so nothing moves when it arrives. */}
          {status === "loading" && (
            <div aria-hidden="true" className="grid min-h-[28rem] place-items-center rounded-[20px] border bg-card">
              <span className="size-8 animate-spin rounded-full border-2 border-border border-t-primary" />
            </div>
          )}

          {/* Record found: active, revoked, ended or reissued */}
          {status === "found" && certificate && (
            <ResultCard certificate={certificate} displayName={displayName} language={language} visibleFields={isActive ? visibleFields : undefined} mark={mark} />
          )}

          {/* ❌ Not found */}
          {status === "not-found" && <ProblemCard kind="notFound" text={text} />}

          {status === "too-many" && <ProblemCard kind="tooMany" text={text} />}

          {/* 📡 Network error */}
          {status === "network-error" && <ProblemCard kind="offline" text={text} onRetry={() => handleVerify(query.trim(), query !== tokenFromUrl)} />}
        </div>
        <div className={`space-y-5 ${answering ? "mt-5" : ""}`}>
          {/* What can be done with an active certificate */}
          {status === "found" && certificate && isActive && (
            <>
              <details className="rounded-xl border p-4">
                <summary className="cursor-pointer text-sm font-bold">{text.linkedIn}</summary>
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
            </>
          )}
          {status === "found" && (
            <p className="text-center text-xs text-muted-foreground">{fillText(text.problem, { issuer: displayName })}</p>
          )}

          {/* The one place for an offer, or a way to ask for a renewal. Digital certificates only. Never on a revoked or replaced certificate. */}
          {status === "found" && certificate && issuerProfile && ["active", "ended", "expired"].includes(certificate.status) && (
            <WhenReached key={`${certificate.id}:${certificate.status}`}>
              <ErrorBoundary fallback={null}>
                <Suspense fallback={null}>
                  <ScanOffer certificateId={certificate.id} status={certificate.status} issuer={displayName} language={language} />
                </Suspense>
              </ErrorBoundary>
            </WhenReached>
          )}

          <form className={`space-y-2 ${answering ? "border-t pt-5" : ""}`} onSubmit={(event) => { event.preventDefault(); window.scrollTo(0, 0); void handleVerify(query.trim(), query !== tokenFromUrl); }}>
            <Label htmlFor="verify-query">{text.codeLabel}</Label>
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
                {text.verify}
              </Button>
            </div>
          </form>
          {status === "found" && !issuerOnly && (
            <VerifiedBy text={text} />
          )}
        </div>
      </div>
    </PublicLayout>
  );
};

/* ─── Sub-components ──────────────────────────── */

/** Waits until the visitor has nearly scrolled to it. Before that nothing is fetched, and nothing counts as shown. */
const WhenReached = ({ children }: { children: ReactNode }) => {
  const place = useRef<HTMLDivElement>(null);
  const [reached, setReached] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      setReached(true);
    }, { rootMargin: "0px 0px 100px" });
    observer.observe(place.current!);
    return () => observer.disconnect();
  }, []);
  return <div ref={place}>{reached && children}</div>;
};

const Row = ({ label, value }: { label: string; value: ReactNode }) => (
  <div className="flex justify-between py-2.5 border-b border-border last:border-0">
    <span className="text-muted-foreground">{label}</span>
    <span className="font-medium text-foreground text-right max-w-[60%] break-words">{value}</span>
  </div>
);

const card = "rounded-[20px] border bg-card p-6"; // No fade: it replaces the quick first answer, which must not blink.
const badge = "mb-3 flex h-14 w-14 items-center justify-center rounded-full";

/** Free and Starter only. */
export const VerifiedBy = ({ text }: { text: VerifyText }) => (
  <p className="text-center text-xs text-muted-foreground">{text.verifiedBy} <Link to="/" className="font-semibold underline-offset-2 hover:underline">Qertiva</Link></p>
);

/** Also drawn in the branding preview, so that shows what a visitor sees. */
export const ResultCard = ({ certificate, displayName, language, visibleFields = [], mark }: {
  certificate: CertificateResult;
  displayName: string;
  language: LanguageCode;
  visibleFields?: [string, string][];
  /** The issuer's logo or colour, beside its name. */
  mark?: ReactNode;
}) => {
  const { results, rows, states, compare } = verifyText(language);
  const { status } = certificate;
  const verdict = results[status as keyof VerifyText["results"]] ?? { title: `Certificate ${status}`, text: "" };
  const active = status === "active";
  const Icon = active ? CheckCircle : status === "revoked" ? AlertTriangle : Clock;
  const tone = active ? "text-success" : "text-warning";
  return (
    <div className={`${card} ${active ? "border-success/25" : "border-warning/25"}`}>
      <div className="mb-5 flex flex-col items-center text-center">
        <div className={`${badge} ${active ? "bg-success-soft" : "bg-warning-soft"}`}><Icon className={`h-8 w-8 ${tone}`} /></div>
        <h3 className={`font-heading text-2xl font-bold ${tone}`}>{verdict.title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{verdict.text}</p>
        <p className="mt-3 text-sm font-semibold">{compare}</p>
      </div>
      <div className="space-y-0 text-sm">
        <div className="flex justify-between border-b border-border py-2.5">
          <span className="text-muted-foreground">{rows.status}</span>
          <span className={`inline-flex items-center gap-1 text-right font-medium ${tone}`}>
            <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" /> {states[status as keyof typeof states] ?? verdict.title}
          </span>
        </div>
        {certificate.recipient_name && <Row label={rows.issuedTo} value={certificate.recipient_name} />}
        <Row label={rows.issuedBy} value={mark ? <span className="inline-flex items-center gap-2">{mark} {displayName}</span> : displayName} />
        <Row label={rows.issuedOn} value={languageDate(certificate.issued_at, language)} />
        {certificate.valid_until && ["active", "ended"].includes(status) && <Row label={rows.validUntil} value={languageDate(certificate.valid_until, language)} />}
        <Row label={rows.codeNumber} value={certificate.serial_number} />
        {visibleFields.map(([key, val]) => (
          <Row key={key} label={key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())} value={String(val)} />
        ))}
      </div>
    </div>
  );
};

/** No answer to show: an unknown code, too many tries, or no connection. */
const ProblemCard = ({ kind, text, onRetry }: { kind: "notFound" | "tooMany" | "offline"; text: VerifyText; onRetry?: () => void }) => {
  const unknown = kind === "notFound";
  const Icon = unknown ? XCircle : kind === "tooMany" ? Clock : WifiOff;
  const tone = unknown ? "text-destructive" : "text-warning";
  return (
    <div className={`${card} flex flex-col items-center text-center ${unknown ? "border-destructive/25" : "border-warning/25"}`}>
      <div className={`${badge} ${unknown ? "bg-destructive-soft" : "bg-warning-soft"}`}><Icon className={`h-8 w-8 ${tone}`} /></div>
      <h2 className={`font-heading text-2xl font-bold ${tone}`}>{text.results[kind].title}</h2>
      <p className="mt-2 text-sm text-muted-foreground">{text.results[kind].text}</p>
      {onRetry && <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}><RefreshCw className="h-3.5 w-3.5" /> {text.retry}</Button>}
    </div>
  );
};

export default Verify;
