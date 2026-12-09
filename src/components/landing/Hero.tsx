import { useEffect, useState } from "react";
import { ArrowDown, ArrowRight, ArrowUpRight, Check, FileText, ScanLine } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { DesignArtwork } from "@/components/DesignGallery";
import { certificateDesigns, designSignupPath } from "@/lib/certificate-designs";
import { buildQrDataUrl } from "@/lib/certificate-html-renderer";
import { FREE_CERTIFICATES } from "@/lib/pricing";
import { audiences } from "./audiences";

const featuredDesign = certificateDesigns.find(({ id }) => id === "completion")!;

export default function Hero() {
  const [sampleQr, setSampleQr] = useState<string>();

  useEffect(() => {
    let active = true;
    void buildQrDataUrl(new URL("/verify", window.location.origin).href)
      .then((url) => { if (active) setSampleQr(url); }, () => {});
    return () => { active = false; };
  }, []);

  return (
    <section aria-labelledby="hero-title" className="page-width pb-10 pt-4 sm:pb-14 sm:pt-7">
      <div className="grid overflow-hidden rounded-[1.5rem] border border-[#e0d6f0] bg-[#f2ecfb] md:grid-cols-2">
        <div className="min-w-0 self-center px-4 py-6 min-[360px]:px-5 sm:px-7 sm:py-9 lg:px-9 xl:px-11 xl:py-12">
          <h1 id="hero-title" tabIndex={-1} className="font-extrabold tracking-[-0.055em]">
            <span className="block text-[clamp(2rem,10vw,3.6rem)] leading-[1.03] tracking-[-0.055em] md:text-[clamp(2.25rem,4.5vw,4.1rem)]">
              Create verifiable <span className="block text-primary">certificates</span>
            </span>{" "}
            <span className="mt-2 block text-[clamp(1.15rem,4.5vw,1.5rem)] font-medium leading-tight tracking-[-0.035em]">
              for conferences, events, and training.
            </span>
          </h1>
          <p className="mt-4 max-w-[40ch] text-[0.96rem] leading-relaxed text-[#554861] sm:text-base">
            Turn a spreadsheet into personalized PDFs. Scan the QR code to verify each certificate.
          </p>
          <div className="mt-5 grid gap-2 min-[380px]:flex min-[380px]:flex-wrap sm:mt-6">
            <Button asChild className="h-11 rounded-xl px-4 font-bold lg:px-5">
              <Link to="/login?mode=signup">Start free <ArrowRight aria-hidden="true" /></Link>
            </Button>
            <Button asChild variant="outline" className="h-11 rounded-xl border-[#ccc0df] bg-white/70 px-3 font-semibold lg:px-4">
              <Link to="/verify"><ScanLine aria-hidden="true" /> Verify a certificate</Link>
            </Button>
          </div>
          <p className="mt-2.5 flex items-center gap-1.5 text-sm text-[#554861]">
            <Check className="size-4 text-primary" aria-hidden="true" /> {FREE_CERTIFICATES} certificates free at signup
          </p>
          <nav aria-label="Find your use case" className="mt-4 flex flex-wrap gap-x-2 border-t border-[#d8cce7] pt-0.5 min-[360px]:gap-x-3 sm:mt-6 lg:gap-x-5">
            {audiences.map(({ id, label }) => (
              <a key={id} href={`#${id}`} className="inline-flex items-center gap-0.5 rounded-sm text-xs font-bold text-[#51337f] hover:underline min-[360px]:gap-1 lg:text-sm">
                {label} <ArrowDown className="size-3" aria-hidden="true" />
              </a>
            ))}
          </nav>
        </div>
        <div className="landing-sample">
          <div className="relative z-10 mx-auto w-full max-w-[31rem]">
            <span className="mb-4 inline-flex items-center gap-1.5 rounded-full bg-white/85 px-2.5 py-1 text-xs font-bold text-[#4d326d] sm:mb-6">
              <FileText className="size-3.5" aria-hidden="true" /> Sample
            </span>
            <DesignArtwork design={featuredDesign} qrDataUrl={sampleQr} className="-rotate-2 shadow-[0_14px_26px_-8px_#38254b66,0_2px_4px_#38254b29]" />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2 text-[#39264e] sm:mt-4">
              <span className="text-xs font-medium sm:text-sm">Completion template</span>
              <Link to={designSignupPath(featuredDesign.id)} className="inline-flex items-center gap-1 rounded-sm text-xs font-bold hover:underline sm:text-sm">
                Use template <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
