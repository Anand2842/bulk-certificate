import { ArrowUpRight, Check } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import CertificatePreview from "@/components/CertificatePreview";
import { builtInIssuanceTemplate, certificateDesigns, designSignupPath } from "@/lib/certificate-designs";
import { beforeLaunch, FREE_CERTIFICATES } from "@/lib/pricing";
import { sampleCertificate, samplePath } from "@/lib/sample-certificate";
import { SectionMark } from "./SectionMark";
import { useSampleQr } from "./use-sample-qr";

const featuredDesign = certificateDesigns.find(({ id }) => id === sampleCertificate.design)!;
// The code is larger than on the design itself, so a phone can read it from the screen.
const sampleTemplate = { ...builtInIssuanceTemplate(featuredDesign), qr_size: 112, qr_code_x: 87, qr_code_y: 83.5 };
const chapters = ["Certificate templates", "Bulk QR generation", "Traceability"];
const marquee = ["Design", "Generate", "Verify", "Templates", "Bulk QR", "Traceability"];

function Seal() {
  return (
    <svg viewBox="0 0 120 120" aria-hidden="true" className="seal-spin absolute -right-2 -top-9 z-10 size-20 sm:-right-5 sm:-top-12 sm:size-28">
      <defs><path id="seal-circle" d="M60,60 m-46,0 a46,46 0 1,1 92,0 a46,46 0 1,1 -92,0" /></defs>
      <circle cx="60" cy="60" r="58" className="fill-brand-red" />
      <circle cx="60" cy="60" r="34" fill="none" stroke="#fff" opacity=".55" />
      <text className="fill-white font-mono text-[10.5px] font-semibold tracking-[0.3em]">
        <textPath href="#seal-circle">QERTIVA · SCAN AND COMPARE ·</textPath>
      </text>
      <path d="m48 60 8.5 8.5L74 51" stroke="#fff" strokeWidth="4.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function Hero() {
  const sampleQr = useSampleQr(samplePath, 4);

  return (
    <section aria-labelledby="hero-title" className="on-ink relative overflow-hidden bg-brand-ink pt-[4.5rem] text-brand-paper">
      <div className="page-width relative grid grid-cols-1 items-center gap-12 pb-14 pt-10 sm:pb-16 sm:pt-16 lg:grid-cols-[1.05fr_.95fr] lg:gap-14">
        <div className="min-w-0">
          {beforeLaunch() && <p className="mb-5 inline-block rounded-full border border-brand-paper/35 px-4 py-1.5 text-sm font-bold">Launching 19 January 2027 — India first</p>}
          <SectionMark className="text-brand-stone">Everything around the certificate</SectionMark>
          <h1 id="hero-title" tabIndex={-1} className="text-[clamp(2.75rem,6.6vw,5.9rem)] font-semibold leading-[1.02] tracking-[-0.015em]">
            <span className="block">Certificates</span>{" "}
            <em className="block font-serif font-medium tracking-normal text-brand-blush">that prove</em>{" "}
            <span className="block">themselves<span className="text-brand-red">.</span></span>
          </h1>
          <p className="mt-7 max-w-[30rem] text-lg text-brand-stone sm:text-xl">
            <strong className="block font-black text-brand-paper">Design. Generate. Verify.</strong>
            Templates, bulk QR and traceability — the whole life of a certificate, in one place.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="xl"><Link to="/login?mode=signup">Start free</Link></Button>
            <Button asChild size="xl" variant="outline" className="border-brand-paper/35 hover:border-brand-paper hover:bg-brand-paper hover:text-brand-ink">
              <a href="#templates">View templates</a>
            </Button>
          </div>
          <p className="mt-4 flex items-center gap-2 text-sm text-brand-stone">
            <Check className="size-4" aria-hidden="true" /> {FREE_CERTIFICATES} free certificates every year, QR verification included
          </p>
          <ol className="mt-10 grid grid-cols-3 border-t border-brand-paper/15">
            {chapters.map((chapter) => (
              <li key={chapter} className="border-brand-paper/15 pr-3 pt-4 text-sm font-bold leading-snug sm:text-base [&+li]:border-l [&+li]:pl-4">
                {chapter}
              </li>
            ))}
          </ol>
        </div>
        <div className="mx-auto w-full min-w-0 max-w-[36rem]">
          <div className="relative">
            <figure aria-label="Sample certificate" className="-rotate-2 overflow-hidden rounded-lg shadow-[0_50px_110px_#0009]">
              <CertificatePreview template={sampleTemplate} fields={featuredDesign.fields} recipientName={sampleCertificate.recipientName}
                recipientData={sampleCertificate.recipientData} orgName={sampleCertificate.issuer} certificateId={sampleCertificate.code} qrDataUrl={sampleQr} instant />
            </figure>
            <Seal />
          </div>
          <div className="mt-7 flex flex-wrap items-center justify-end gap-x-4 text-sm">
            <span className="text-brand-stone">Sample certificate. The details are made up.</span>
            <Link to={samplePath} className="inline-flex items-center rounded-sm font-bold hover:underline">See its record</Link>
            <a href="/samples/qertiva-sample-certificate.pdf" className="inline-flex items-center rounded-sm font-bold hover:underline">Print-ready PDF</a>
            <Link to={designSignupPath(featuredDesign.id)} className="inline-flex items-center gap-1 rounded-sm font-bold hover:underline">
              Use this template <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
      <div aria-hidden="true" className="relative overflow-hidden bg-brand-red py-4 text-white">
        <div className="marquee-track flex w-max font-heading text-[clamp(1.4rem,2.8vw,2.1rem)] font-semibold tracking-[-0.01em]">
          {Array.from({ length: 4 }, () => marquee).flat().map((word, index) => (
            <span key={index} className="whitespace-nowrap pr-[.7em]">
              {index % 2 ? <em className="font-serif font-medium tracking-normal">{word}</em> : word}
              <span className="pl-[.7em] opacity-55">·</span>
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
