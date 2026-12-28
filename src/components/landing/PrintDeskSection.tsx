import { ArrowRight, Check } from "lucide-react";
import { Link } from "react-router-dom";
import { DesignArtwork } from "@/components/DesignGallery";
import { Button } from "@/components/ui/button";
import { certificateDesigns } from "@/lib/certificate-designs";
import { SectionMark } from "./SectionMark";
import { useSampleQr } from "./use-sample-qr";

const design = certificateDesigns.find(({ id }) => id === "coaching-merit")!;

const steps = [
  { title: "One order", detail: "Upload the artwork as a PDF or PNG, then the list of names. Every sheet gets its own QR code." },
  { title: "Approved before ink", detail: "Send the organiser a private link to sample pages. They approve them or ask for changes, without an account." },
  { title: "Files for the press", detail: "Get one print PDF with trim and bleed, a separate PDF for each person, and a list of every code." },
  { title: "Reprint one sheet", detail: "A sheet was lost or damaged? Print it again with the same code, not the whole run." },
];

const cropMarks = ["left-5 top-0 h-3 border-l", "right-5 top-0 h-3 border-l", "bottom-0 left-5 h-3 border-l", "bottom-0 right-5 h-3 border-l",
  "left-0 top-5 w-3 border-t", "right-0 top-5 w-3 border-t", "bottom-5 left-0 w-3 border-t", "bottom-5 right-0 w-3 border-t"];

export default function PrintDeskSection() {
  const sampleQr = useSampleQr();
  return (
    <section aria-labelledby="print-desk" className="page-width grid grid-cols-1 items-center gap-14 pb-20 sm:pb-28 lg:grid-cols-2 lg:gap-20">
      <div className="min-w-0">
        <SectionMark number="05">Print Desk</SectionMark>
        <h2 id="print-desk" tabIndex={-1} className="landing-title">On paper, <em>and still provable.</em></h2>
        <p className="mt-6 max-w-[32rem] text-lg text-muted-foreground">
          Most certificates still get handed over on a stage. Print Desk takes a printed order from artwork to press, with a working QR code on every sheet.
        </p>
        <ol className="mt-9 border-t-2 border-foreground">
          {steps.map(({ title, detail }, index) => (
            <li key={title} className="flex items-baseline gap-4 border-b py-4">
              <span aria-hidden="true" className="font-mono text-xs font-semibold text-primary">0{index + 1}</span>
              <p><strong>{title}.</strong> <span className="text-muted-foreground">{detail}</span></p>
            </li>
          ))}
        </ol>
        <Button asChild size="lg" className="mt-8"><Link to="/login?mode=signup">Start a print order <ArrowRight aria-hidden="true" /></Link></Button>
      </div>
      <figure className="min-w-0">
        <div className="relative bg-card p-9 shadow-[0_40px_90px_#12121626] sm:p-12">
          {cropMarks.map((mark) => <span key={mark} aria-hidden="true" className={`absolute border-foreground/60 ${mark} sm:scale-125`} />)}
          <DesignArtwork design={design} qrDataUrl={sampleQr} className="rounded-none shadow-none" />
          <p className="absolute -bottom-5 right-4 flex items-center gap-2 rounded-full bg-foreground px-4 py-2.5 text-sm font-bold text-background sm:right-8">
            <Check className="size-4" aria-hidden="true" /> Approved by the organiser
          </p>
        </div>
        <figcaption className="mt-9 text-sm text-muted-foreground">Sample press sheet with trim marks.</figcaption>
      </figure>
    </section>
  );
}
