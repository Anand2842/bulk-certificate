import { ArrowRight, QrCode } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { DesignArtwork } from "@/components/DesignGallery";
import { certificateDesigns } from "@/lib/certificate-designs";
import { FREE_CERTIFICATES } from "@/lib/pricing";

const Hero = () => (
  <section className="page-width pb-12 pt-7 sm:pb-16 sm:pt-10">
    <div className="grid overflow-hidden rounded-[1.75rem] bg-[#eae0ff] lg:grid-cols-[1fr_1fr]">
      <div className="relative z-10 self-center px-5 pb-4 pt-10 sm:px-10 sm:pt-14 lg:py-16 xl:px-14">
        <h1 className="max-w-[12ch] text-[2.7rem] font-black leading-[0.99] tracking-[-0.065em] sm:text-6xl xl:text-[5rem]">
          Create certificates worth <span className="text-primary">keeping.</span>
        </h1>
        <p className="mt-5 max-w-[34ch] text-base leading-relaxed text-[#504163] sm:text-lg">
          Pick a design, add one recipient or a spreadsheet, and download PDFs with QR verification.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3 sm:mt-8">
          <Button size="lg" asChild><Link to="/login?mode=signup">Create an account <ArrowRight /></Link></Button>
          <Button size="lg" variant="ghost" asChild><Link to="/verify"><QrCode /> Verify</Link></Button>
        </div>
        <p className="mt-4 text-sm font-medium text-[#504163]">{FREE_CERTIFICATES} certificates free when you sign up.</p>
      </div>
      <div className="studio-grid relative isolate min-h-[16rem] sm:min-h-[24rem] lg:min-h-[31rem]" aria-label="CertifyPro template previews">
        <div aria-hidden="true" className="absolute left-[13%] top-[8%] aspect-square w-[69%] rounded-full bg-[#d7c6fa]" />
        <DesignArtwork design={certificateDesigns[2]} className="absolute right-[10%] top-[16%] w-[57%] rotate-[13deg]" />
        <DesignArtwork design={certificateDesigns[1]} className="absolute bottom-[13%] right-[10%] w-[57%] rotate-[9deg]" />
        <DesignArtwork design={certificateDesigns[0]} className="absolute left-[10%] top-[31%] w-[69%] -rotate-[9deg]" />
      </div>
    </div>
  </section>
);

export default Hero;
