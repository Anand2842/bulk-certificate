import { useState } from "react";
import { Check, Clock, ScanLine, X } from "lucide-react";
import { Link } from "react-router-dom";
import { QertivaMark } from "@/components/Brand";
import { Button } from "@/components/ui/button";
import { certificateVerdict } from "@/lib/verdict";
import { SectionMark } from "./SectionMark";
import { samplePath } from "@/lib/sample-certificate";
import { useSampleQr } from "./use-sample-qr";

const points = [
  { lead: "A QR code and code number on every certificate.", rest: "No two alike, each traceable to its issuer and recipient." },
  { lead: "Verifiable for life.", rest: "For as long as Qertiva operates, with no renewal fee." },
  { lead: "Every outcome, worded exactly.", rest: "Record found, validity ended, or not recognised. Never a guess." },
];

const outcomes = [
  {
    label: "Record found", icon: Check, tone: "text-success", badge: "bg-success-soft",
    title: certificateVerdict("active").title, detail: "Status: Active. Issued by Sunrise Institute to Priya Sharma for Data Analytics on 12 December 2026. Check that this matches the certificate you were given.",
  },
  {
    label: "Validity ended", icon: Clock, tone: "text-warning", badge: "bg-warning-soft",
    title: "Validity ended", detail: "The issuer has ended the validity of this certificate. The record remains.",
  },
  {
    label: "Not recognised", icon: X, tone: "text-destructive", badge: "bg-destructive-soft",
    title: "Not recognised", detail: "We cannot verify this certificate. This code does not match a Qertiva record.",
  },
];

export default function Verification() {
  const sampleQr = useSampleQr(samplePath, 4);
  const [selected, setSelected] = useState(0);
  const { icon: Icon, tone, badge, title, detail } = outcomes[selected];

  return (
    <section aria-labelledby="verification" className="page-width grid grid-cols-1 items-center gap-14 py-20 sm:py-28 lg:grid-cols-2 lg:gap-20">
      <div className="min-w-0">
        <SectionMark>QR verification</SectionMark>
        <h2 id="verification" tabIndex={-1} className="landing-title">One scan. <em>Compare.</em></h2>
        <p className="mt-6 max-w-[30rem] text-lg text-muted-foreground">
          Anyone can scan a Qertiva QR code and compare the certificate with the issuer’s record. No account, no app, no chasing the issuer.
        </p>
        <ul className="mt-9 border-t-2 border-foreground">
          {points.map(({ lead, rest }, index) => (
            <li key={lead} className="flex items-baseline gap-4 border-b py-4">
              <span aria-hidden="true" className="font-mono text-xs font-semibold text-primary">{"ABC"[index]}</span>
              <p><strong>{lead}</strong> <span className="text-muted-foreground">{rest}</span></p>
            </li>
          ))}
        </ul>
        <Button asChild size="lg" className="mt-8 bg-foreground text-background hover:bg-primary">
          <Link to="/verify"><ScanLine aria-hidden="true" /> Verify a certificate</Link>
        </Button>
      </div>
      <div className="grid justify-items-center gap-6">
        <div className="w-full max-w-[21rem] rounded-[46px] bg-brand-ink p-3 shadow-[0_50px_100px_#12121640] sm:rotate-2">
          <div className="min-h-[31rem] rounded-[36px] bg-card px-6 pb-7 pt-6 text-center">
            <p className="flex items-center justify-center gap-1.5 font-heading text-lg font-semibold">
              <QertivaMark className="size-6" /> <span>qertiva<span className="text-brand-red">.</span></span>
            </p>
            <div className="relative mx-auto mt-5 grid size-48 place-items-center rounded-[20px] bg-background">
              <span aria-hidden="true" className="absolute left-3 top-3 size-8 rounded-tl-[10px] border-l-[3.5px] border-t-[3.5px] border-brand-ink" />
              <span aria-hidden="true" className="absolute bottom-3 right-3 size-8 rounded-br-[10px] border-b-[3.5px] border-r-[3.5px] border-brand-ink" />
              {sampleQr && <img src={sampleQr} alt="QR code that opens the record of our sample certificate" className="size-32" />}
              <span key={selected} aria-hidden="true" className="scan-beam absolute inset-x-3.5 h-[3.5px] rounded-full bg-brand-red" />
            </div>
            <div aria-live="polite" className="mt-6">
              <span className={`mx-auto grid size-14 place-items-center rounded-full ${badge} ${tone}`}><Icon className="size-6" strokeWidth={3} aria-hidden="true" /></span>
              <h3 className={`mt-3 text-2xl font-semibold ${tone}`}>{title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{detail}</p>
            </div>
          </div>
        </div>
        <div role="group" aria-label="Sample scan outcomes" className="flex flex-wrap justify-center gap-2">
          {outcomes.map(({ label }, index) => (
            <button key={label} type="button" aria-pressed={selected === index} onClick={() => setSelected(index)}
              className="rounded-full border-[1.5px] bg-card px-4 text-sm font-bold text-muted-foreground transition-colors hover:border-foreground hover:text-foreground aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background">
              {label}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
