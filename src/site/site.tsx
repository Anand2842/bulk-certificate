import type { ReactNode } from "react";
import { Brand } from "@/components/Brand";
import { SectionMark } from "@/components/landing/SectionMark";
import { buttonVariants } from "@/components/ui/button-variants";
import { certificateDesigns, designSignupPath, unreviewedDesigns } from "@/lib/certificate-designs";
import { policyLinks } from "@/lib/business";
import { ENTERPRISE_EMAIL, FREE_CERTIFICATES, SUPPORT_WHATSAPP } from "@/lib/pricing";
import { cn } from "@/lib/utils";

/** Public pages written to plain HTML at build time by scripts/build-site.mjs. They load no app code, so links are plain <a>. */
export type SitePage = {
  path: string;
  title: string;
  description: string;
  body: ReactNode;
  lang?: string;
  image?: string;
  faqs?: Faq[];
  crumbs?: { name: string; path: string }[];
  /** Kept out of search and the sitemap. */
  unlisted?: boolean;
  /** Never written to the public site, only to dist-ssr/drafts for review. */
  draft?: boolean;
};
export type Faq = { question: string; answer: string };

export const signupPath = "/login?mode=signup";
export const whatsAppLink = SUPPORT_WHATSAPP && `https://wa.me/${SUPPORT_WHATSAPP}`;

const footerLinks: [string, string][][] = [
  [["/certificate-templates", "Certificate templates"], ["/#pricing", "Pricing"], ["/verify", "Verify a certificate"]],
  [["/help", "Help centre"], [`mailto:${ENTERPRISE_EMAIL}`, "Email support"], ...(whatsAppLink ? [[whatsAppLink, "WhatsApp support"] as [string, string]] : [])],
  ...(policyLinks.length ? [policyLinks] : []),
];

export function SiteShell({ children }: { children: ReactNode }) {
  return (
    <div className="landing-page min-h-screen bg-background">
      <a href="#main" className="sr-only z-50 items-center rounded-lg bg-card px-4 font-bold text-primary focus-visible:not-sr-only focus-visible:fixed focus-visible:left-3 focus-visible:top-2 focus-visible:inline-flex">Skip to content</a>
      <header className="border-b bg-card">
        <div className="page-width flex min-h-[4.5rem] items-center justify-between gap-3">
          <Brand />
          <nav aria-label="Main navigation" className="flex items-center gap-1 text-[0.95rem] font-bold sm:gap-5">
            <a href="/certificate-templates" className="hidden items-center hover:underline sm:inline-flex">Templates</a>
            <a href="/#pricing" className="hidden items-center hover:underline sm:inline-flex">Pricing</a>
            <a href="/help" className="inline-flex items-center px-2 hover:underline">Help</a>
            <a href={signupPath} className={buttonVariants()}>Start free</a>
          </nav>
        </div>
      </header>
      <main id="main">{children}</main>
      <footer className="bg-brand-ink pb-10 pt-14 text-brand-stone">
        <div className="page-width flex flex-wrap justify-between gap-10">
          <div className="max-w-sm [&>a]:text-brand-paper">
            <Brand />
            <p className="mt-3">Certificates that prove themselves. Templates, bulk QR and traceability.</p>
          </div>
          <nav aria-label="Footer navigation" className="flex flex-wrap gap-12 font-bold text-brand-paper">
            {footerLinks.map((links) => (
              <ul key={links[0][0]}>
                {links.map(([href, label]) => <li key={href}><a href={href} className="inline-flex items-center hover:text-brand-blush">{label}</a></li>)}
              </ul>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  );
}

export function Intro({ mark, title, children, actions }: { mark: string; title: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="page-width pb-10 pt-12 sm:pt-16">
      <SectionMark>{mark}</SectionMark>
      <h1 className="max-w-[22ch] text-[clamp(2.2rem,5vw,4rem)] font-semibold leading-[1.06] tracking-[-0.015em]">{title}</h1>
      <div className="mt-6 max-w-[42rem] space-y-4 text-lg text-muted-foreground">{children}</div>
      {actions && <div className="mt-8 flex flex-wrap gap-3">{actions}</div>}
    </section>
  );
}

export const StartButton = ({ href = signupPath, children = "Start free" }: { href?: string; children?: ReactNode }) =>
  <a href={href} className={buttonVariants({ size: "xl" })}>{children}</a>;

export function Block({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  return (
    <section className="page-width py-8 sm:py-10">
      <h2 className="text-[clamp(1.6rem,3vw,2.3rem)] font-semibold leading-tight tracking-[-0.01em]">{title}</h2>
      <div className={cn("mt-5 space-y-4 text-base leading-relaxed", !wide && "max-w-[46rem]")}>{children}</div>
    </section>
  );
}

export function Samples({ ids }: { ids: string[] }) {
  return (
    <ul className="grid gap-5 sm:grid-cols-2">
      {ids.map((id, index) => {
        const design = [...certificateDesigns, ...unreviewedDesigns].find((item) => item.id === id); // A page on hold can show a design on hold.
        if (!design) throw new Error(`No design called ${id}`);
        return (
          <li key={id} className="overflow-hidden rounded-2xl border bg-card">
            <img src={`/samples/${id}.jpg`} width={1200} height={848} alt={`Sample: ${design.name}, made out to ${design.sampleName}, with a QR code`}
              loading={index ? "lazy" : "eager"} className="h-auto w-full" />
            <div className="flex flex-wrap items-center justify-between gap-x-4 px-5 py-3">
              <h3 className="font-bold">{design.name}</h3>
              <a href={designSignupPath(id)} className="landing-text-link">Use this design</a>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function Table({ head, rows, caption }: { head: ReactNode[]; rows: ReactNode[][]; caption: string }) {
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card" tabIndex={0} role="region" aria-label={caption}>
      <table className={cn("w-full text-left text-[0.95rem]", head.length > 2 && "min-w-[34rem]")}>
        <caption className="sr-only">{caption}</caption>
        <thead><tr className="border-b bg-secondary">{head.map((cell, index) => <th key={index} scope="col" className="px-4 py-3 font-bold">{cell}</th>)}</tr></thead>
        <tbody className="divide-y">
          {rows.map((row, index) => (
            <tr key={index} className="align-top">
              {row.map((cell, column) => column ? <td key={column} className="px-4 py-3">{cell}</td> : <th key={column} scope="row" className="px-4 py-3 font-bold">{cell}</th>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const Wording = ({ children, lang }: { children: ReactNode; lang?: string }) =>
  <blockquote lang={lang} className="rounded-2xl border border-border bg-card px-5 py-4 leading-loose">{children}</blockquote>;

export const Steps = ({ items }: { items: ReactNode[] }) =>
  <ol className="list-decimal space-y-2 pl-5 marker:font-bold">{items.map((item, index) => <li key={index}>{item}</li>)}</ol>;

export const Bullets = ({ items }: { items: ReactNode[] }) =>
  <ul className="list-disc space-y-2 pl-5">{items.map((item, index) => <li key={index}>{item}</li>)}</ul>;

export function Faqs({ faqs }: { faqs: Faq[] }) {
  return (
    <Block title="Questions">
      <dl className="divide-y border-y-2 border-y-foreground">
        {faqs.map(({ question, answer }) => (
          <div key={question} className="py-4"><dt className="font-bold">{question}</dt><dd className="mt-1 text-muted-foreground">{answer}</dd></div>
        ))}
      </dl>
    </Block>
  );
}

export function Related({ title, links }: { title: string; links: { path: string; label: string }[] }) {
  return (
    <Block title={title}>
      <ul className="flex flex-wrap gap-x-6 gap-y-1">{links.map(({ path, label }) => <li key={path}><a href={path} className="landing-text-link !text-base underline underline-offset-4">{label}</a></li>)}</ul>
    </Block>
  );
}

/** Every page ends here: the generator, with a design already picked when there is one. */
export function Generator({ design, title = "Make yours now." }: { design?: string; title?: string }) {
  return (
    <section className="mt-10 bg-brand-red px-5 py-16 text-center text-white sm:py-20">
      <h2 className="text-[clamp(2.2rem,6vw,4.5rem)] font-semibold leading-none tracking-[-0.015em]">{title}</h2>
      <p className="mx-auto mt-5 max-w-[34rem] text-lg font-medium">
        {FREE_CERTIFICATES} free certificates every year, QR verification included. Type one name, or upload a CSV or Excel sheet for the whole batch.
      </p>
      <a href={design ? designSignupPath(design) : signupPath} className={cn(buttonVariants({ size: "xl" }), "mt-8 bg-white text-brand-red-deep hover:bg-brand-paper")}>Open the certificate generator</a>
    </section>
  );
}
