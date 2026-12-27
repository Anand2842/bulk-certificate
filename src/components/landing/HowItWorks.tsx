import { ArrowRight } from "lucide-react";
import { MAX_CERTIFICATE_BATCH_SIZE } from "@/lib/certificate-issuance";
import { SectionMark } from "./SectionMark";
import { useSampleQr } from "./use-sample-qr";

const steps = [
  { title: "Choose a design", detail: "Pick a Qertiva template, or place your own blank certificate in the editor." },
  { title: "Add your sheet", detail: "Upload CSV or Excel, one row per certificate, or type a single name." },
  { title: "Map and review", detail: "Match columns to fields, check the preview, and choose which details are public." },
  { title: "Generate the batch", detail: "Each certificate gets its own QR code and code number. Download one PDF or the whole ZIP." },
];

const rows = [
  ["Priya Sharma", "Data Analytics"],
  ["Arjun Nair", "Data Analytics"],
  ["Sofia Rossi", "UX Design"],
  ["Rohan Mehta", "UX Design"],
  ["Ananya Iyer", "Product Management"],
];

const fan = ["-rotate-[14deg] -translate-x-[16%]", "-rotate-[7deg] -translate-x-[8%]", "rotate-0", "rotate-[7deg] translate-x-[8%]", "rotate-[14deg] translate-x-[16%]"];

export default function HowItWorks() {
  const sampleQr = useSampleQr();

  return (
    <section aria-labelledby="bulk" className="on-ink overflow-hidden bg-brand-ink py-20 text-brand-paper sm:py-28">
      <div className="page-width">
        <div className="mb-12 flex flex-wrap items-end justify-between gap-6 sm:mb-16">
          <div>
            <SectionMark number="02" className="text-brand-stone">Bulk QR generation</SectionMark>
            <h2 id="bulk" tabIndex={-1} className="landing-title">Names in. <em>Proof out.</em></h2>
          </div>
          <p className="max-w-[21rem] text-lg text-brand-stone">
            A spreadsheet in. A thousand certificates out. One batch takes up to {MAX_CERTIFICATE_BATCH_SIZE.toLocaleString("en-IN")} recipients.
          </p>
        </div>
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-[1fr_auto_1fr] lg:gap-12">
          <div className="min-w-0 rounded-[20px] border border-brand-paper/15 bg-brand-ink-2 p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <b className="font-black">graduates-2026.xlsx</b>
              <span className="font-mono text-xs tracking-widest text-brand-stone">SAMPLE</span>
            </div>
            <table className="w-full text-left text-sm sm:text-base">
              <thead className="font-mono text-xs uppercase tracking-[0.16em] text-brand-stone">
                <tr><th className="pb-2.5 font-semibold">Name</th><th className="pb-2.5 font-semibold">Programme</th></tr>
              </thead>
              <tbody className="font-bold">
                {rows.map(([name, programme]) => (
                  <tr key={name} className="border-t border-brand-paper/10"><td className="py-2.5 pr-3">{name}</td><td className="py-2.5">{programme}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <ArrowRight className="mx-auto size-10 rotate-90 text-brand-red lg:rotate-0" aria-hidden="true" />
          <div aria-hidden="true" className="relative mx-auto grid h-64 w-full max-w-md place-items-center sm:h-80">
            {rows.map(([name], index) => (
              <div key={name} className={`absolute aspect-[1.414] w-[62%] origin-bottom rounded-lg bg-brand-paper p-4 text-center text-brand-ink shadow-[0_24px_60px_#0008] ${fan[index]}`}>
                <span className="absolute inset-2 rounded border border-brand-red/50" />
                <span className="block pt-2 font-mono text-[0.5rem] font-semibold uppercase tracking-[0.2em] text-brand-red-deep">Certificate of completion</span>
                <span className="mt-3 block font-serif text-2xl font-medium italic sm:mt-5 sm:text-3xl">{name}</span>
                {sampleQr && <img src={sampleQr} alt="" className="absolute bottom-4 right-4 size-9 sm:size-11" />}
              </div>
            ))}
          </div>
        </div>
        <ol className="mt-16 grid gap-x-6 gap-y-8 border-t border-brand-paper/15 pt-8 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map(({ title, detail }, index) => (
            <li key={title}>
              <span aria-hidden="true" className="font-mono text-xs font-medium text-brand-blush">0{index + 1}</span>
              <h3 className="mt-2 text-xl font-semibold">{title}</h3>
              <p className="mt-2 text-brand-stone">{detail}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
