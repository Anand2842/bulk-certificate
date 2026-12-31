import { SectionMark } from "./SectionMark";

const steps = [
  { title: "Issued", detail: "Generated from your sheet, each certificate with its own QR code and code number." },
  { title: "Checked", detail: "An employer, client or recipient scans the code and compares the record with the certificate." },
  { title: "Kept current", detail: "Revoke, expire or reissue it at any time. The code on the original shows its status now." },
];

const records = [
  { code: "QRT-2026-7K4M…", recipient: "Priya Sharma", issued: "12 Dec 2026", status: "Active", tone: "bg-success/25 text-[#5FD3AC]" },
  { code: "QRT-2026-P9XD…", recipient: "Arjun Nair", issued: "12 Dec 2026", status: "Active", tone: "bg-success/25 text-[#5FD3AC]" },
  { code: "QRT-2026-3HWT…", recipient: "Sofia Rossi", issued: "20 Jan 2026", status: "Reissued", tone: "bg-warning/25 text-[#F2C572]" },
];

export default function Traceability() {
  return (
    <section aria-labelledby="traceability" className="page-width pb-20 sm:pb-28">
      <div className="on-ink rounded-[32px] bg-brand-ink px-5 py-10 text-brand-paper sm:p-14">
        <SectionMark className="text-brand-stone">Traceability</SectionMark>
        <h2 id="traceability" tabIndex={-1} className="landing-title">Every code, <em>accounted for.</em></h2>
        <ol className="mt-12 grid gap-8 md:grid-cols-3 md:gap-0">
          {steps.map(({ title, detail }, index) => (
            <li key={title} className="relative border-l-2 border-brand-red pl-6 md:border-l-0 md:border-t-2 md:pl-0 md:pr-8 md:pt-8">
              <span aria-hidden="true" className={`absolute -left-[9px] top-1 size-4 rounded-full border-[3px] md:-top-[9px] md:left-0 ${index === steps.length - 1 ? "border-brand-red bg-brand-red" : "border-brand-paper bg-brand-ink"}`} />
              <h3 className="text-2xl font-semibold">{title}</h3>
              <p className="mt-2 text-brand-stone">{detail}</p>
            </li>
          ))}
        </ol>
        <div className="mt-12 rounded-[20px] border border-brand-paper/15 bg-brand-ink-2 px-4 pb-3 pt-5 sm:px-6">
          <p className="mb-2 font-mono text-xs uppercase tracking-[0.14em] text-brand-stone">Certificates · sample</p>
          <table className="w-full text-left text-sm sm:text-base">
            <thead className="font-mono text-xs uppercase tracking-[0.14em] text-brand-stone">
              <tr>
                <th className="hidden py-2.5 font-semibold sm:table-cell">Code</th><th className="py-2.5 font-semibold">Recipient</th>
                <th className="py-2.5 font-semibold">Issued</th><th className="py-2.5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="font-bold">
              {records.map(({ code, recipient, issued, status, tone }) => (
                <tr key={code} className="border-t border-brand-paper/10">
                  <td className="hidden py-3 pr-3 font-mono text-sm font-medium text-brand-blush sm:table-cell">{code}</td>
                  <td className="py-3 pr-3">{recipient}</td><td className="py-3 pr-3">{issued}</td>
                  <td className="py-3"><span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-black before:size-1.5 before:rounded-full before:bg-current ${tone}`}>{status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
