import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import { designSignupPath } from "@/lib/certificate-designs";
import { audiences } from "./audiences";
import { SectionMark } from "./SectionMark";

export default function UseCases() {
  return (
    <section aria-labelledby="audience-title" className="on-ink bg-brand-ink py-20 text-brand-paper sm:py-28">
      <div className="page-width">
        <SectionMark className="text-brand-stone">Who it is for</SectionMark>
        <h2 id="audience-title" tabIndex={-1} className="landing-title">Made for the <em>people who issue.</em></h2>
        <div className="mt-12 border-t border-brand-paper/15 sm:mt-16">
          {audiences.map(({ id, label, headline, description, templates }, index) => (
            <section key={id} aria-labelledby={id} className="grid gap-x-10 gap-y-4 border-b border-brand-paper/15 py-8 lg:grid-cols-2">
              <div className="flex items-baseline gap-4 sm:gap-6">
                <span aria-hidden="true" className="font-mono text-xs font-medium text-brand-blush">0{index + 1}</span>
                <h3 id={id} tabIndex={-1} className="text-[clamp(1.9rem,4.4vw,3.5rem)] font-semibold leading-none tracking-[-0.02em]">{label}</h3>
              </div>
              <div>
                <p className="text-xl font-bold">{headline}</p>
                <p className="mt-2 max-w-[36rem] text-brand-stone">{description}</p>
                <div className="mt-2 flex flex-wrap gap-x-5">
                  {templates.map((template) => (
                    <Link key={template.id} to={designSignupPath(template.id)} className="landing-text-link !text-brand-blush">
                      {template.label} <ArrowUpRight aria-hidden="true" />
                    </Link>
                  ))}
                </div>
              </div>
            </section>
          ))}
        </div>
      </div>
    </section>
  );
}
