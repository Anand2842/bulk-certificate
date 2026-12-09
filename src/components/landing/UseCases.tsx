import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import { designSignupPath } from "@/lib/certificate-designs";
import { audiences } from "./audiences";

export default function UseCases() {
  return (
    <section aria-labelledby="audience-title" className="page-width pb-12 sm:pb-16">
      <h2 id="audience-title" className="landing-title mb-5 sm:mb-7">Who are you issuing for?</h2>
      <div className="grid gap-3 md:grid-cols-3 md:gap-4">
        {audiences.map(({ id, label, icon: Icon, color, description, templates }) => (
          <section key={id} aria-labelledby={id} className="flex min-w-0 flex-col rounded-2xl border bg-card p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${color}`}>
                <Icon className="size-[22px]" aria-hidden="true" />
              </span>
              <h3 id={id} tabIndex={-1} className="text-xl font-bold tracking-tight">{label}</h3>
            </div>
            <p className="mb-4 mt-3 text-sm leading-relaxed text-muted-foreground">{description}</p>
            <div className="mt-auto flex flex-wrap gap-x-4 border-t pt-1">
              {templates.map((template) => (
                <Link key={template.id} to={designSignupPath(template.id)} className="landing-text-link">
                  {template.label} <ArrowUpRight aria-hidden="true" />
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}
