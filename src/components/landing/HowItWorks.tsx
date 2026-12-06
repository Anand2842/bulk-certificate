import { Download, LayoutTemplate, ScanLine, Users } from "lucide-react";

const steps = [
  { icon: LayoutTemplate, title: "Choose a design", detail: "Start with a certificate template or use your own design." },
  { icon: Users, title: "Add recipients", detail: "Enter one recipient or upload names from CSV or Excel." },
  { icon: ScanLine, title: "Review and issue", detail: "Preview your PDF and choose which details are public." },
  { icon: Download, title: "Download", detail: "Get a PDF or a ZIP of the batch, ready to share." },
];

const HowItWorks = () => (
  <section id="how-it-works" className="page-width scroll-mt-24 pb-14 sm:pb-20">
    <div className="rounded-3xl border bg-card p-5 sm:p-9">
      <h2 className="mb-6 text-3xl font-extrabold tracking-tight sm:text-4xl">How it works</h2>
      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
        {steps.map(({ icon: Icon, title, detail }) => (
          <div key={title} className="flex gap-3 xl:flex-col">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><Icon className="size-5" /></span>
            <div>
              <h3 className="font-bold">{title}</h3>
              <p className="mt-1 max-w-[28ch] text-sm leading-relaxed text-muted-foreground">{detail}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  </section>
);

export default HowItWorks;
