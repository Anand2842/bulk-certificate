import { SectionMark } from "./SectionMark";

const facts = [
  { title: "One sheet", mark: ".", detail: "Your CSV or Excel file becomes the whole batch. Names and details are placed for you." },
  { title: "One scan", mark: ".", detail: "Any phone camera opens the issuer’s record, to compare with the certificate. No app, no account." },
  { title: "One price", mark: ".", detail: "Every QR code stays verifiable for as long as Qertiva operates. No renewal fee." },
];

export default function Idea() {
  return (
    <section aria-labelledby="idea" className="page-width pt-20 sm:pt-28">
      <SectionMark>The certificate nobody can check</SectionMark>
      <h2 id="idea" tabIndex={-1} className="max-w-[66rem] text-[clamp(2rem,4.8vw,4.1rem)] font-semibold leading-[1.08] tracking-[-0.015em]">
        Anyone can print a convincing certificate in an afternoon. Qertiva closes the gap: every certificate carries its own{" "}
        <em className="font-serif font-medium tracking-normal text-brand-red">witness.</em>
      </h2>
      <dl className="mt-14 grid border-t-2 border-foreground sm:mt-20 md:grid-cols-3">
        {facts.map(({ title, mark, detail }) => (
          <div key={title} className="border-b py-6 md:border-b-0 md:pr-6 md:[&+div]:border-l md:[&+div]:pl-6">
            <dt className="font-heading text-[clamp(2rem,3.6vw,3.1rem)] font-semibold leading-none tracking-[-0.02em]">
              {title}<span className="text-brand-red">{mark}</span>
            </dt>
            <dd className="mt-3 max-w-[19rem] text-muted-foreground">{detail}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
