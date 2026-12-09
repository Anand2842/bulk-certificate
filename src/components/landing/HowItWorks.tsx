import { ArrowRight, QrCode } from "lucide-react";
import { Link } from "react-router-dom";

const steps = [
  { title: "Choose a design", detail: "Pick a CertifyPro template or use a design from your workspace." },
  { title: "Add recipients", detail: "Type one name or upload a CSV or Excel file. Match your columns to the certificate fields." },
  { title: "Review and issue", detail: "Check the preview and choose which extra details to publish. Then issue your certificates." },
  { title: "Download PDFs", detail: "Save an individual PDF or download the whole batch as a ZIP." },
];

export default function HowItWorks() {
  return (
    <section aria-labelledby="how-it-works" className="page-width pb-12 sm:pb-16">
      <div className="rounded-3xl border bg-card p-5 sm:p-8">
        <h2 id="how-it-works" tabIndex={-1} className="landing-title">How it works</h2>
        <ol className="my-6 grid gap-5 sm:grid-cols-2 lg:my-8 lg:grid-cols-4">
          {steps.map(({ title, detail }, index) => (
            <li key={title} className="flex gap-3 lg:flex-col">
              <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-secondary text-sm font-bold text-primary">{index + 1}</span>
              <div>
                <h3 className="font-bold">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{detail}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-xl bg-[#f3effb] p-4 sm:px-5">
          <div className="flex min-w-0 flex-1 basis-72 items-start gap-3">
            <QrCode className="mt-0.5 size-6 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <h3 className="font-bold">What a QR scan shows</h3>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">An active certificate shows the recipient, issuer, issue date, ID, and any details you made public. The same QR code shows its current status if that changes.</p>
            </div>
          </div>
          <Link to="/verify" className="landing-text-link">Verify a certificate <ArrowRight aria-hidden="true" /></Link>
        </div>
      </div>
    </section>
  );
}
