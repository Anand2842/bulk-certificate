import { Link } from "react-router-dom";
import { Brand } from "@/components/Brand";
import { policyLinks } from "@/lib/business";
import { ENTERPRISE_EMAIL } from "@/lib/pricing";

const columns = [
  { title: "Product", links: [["#templates", "Templates"], ["#bulk", "Bulk QR"], ["#verification", "Verification"], ["#traceability", "Traceability"], ["#features", "Features"], ["/certificate-templates", "Certificate formats"]] },
  { title: "Company", links: [["#audience-title", "Who it is for"], ["#pricing", "Pricing"], ["#faq", "FAQ"], ["/help", "Help centre"], [`mailto:${ENTERPRISE_EMAIL}`, "Contact support"]] },
  ...(policyLinks.length ? [{ title: "About and policies", links: policyLinks }] : []),
];

const Footer = () => (
  <footer className="bg-brand-ink pb-10 pt-16 text-brand-stone">
    <div className="page-width">
      <div className="flex flex-wrap items-start justify-between gap-10">
        <div className="max-w-sm [&>a]:text-brand-paper">
          <Brand />
          <p className="mt-3">Certificates that prove themselves. Everything around the certificate: templates, bulk QR, traceability.</p>
        </div>
        <nav aria-label="Footer navigation" className="flex flex-wrap gap-12 sm:gap-16">
          {columns.map(({ title, links }) => (
            <div key={title}>
              <h2 className="mb-2 font-mono text-xs font-semibold uppercase tracking-[0.18em]">{title}</h2>
              <ul className="font-bold text-brand-paper">
                {links.map(([href, label]) => <li key={href}><a href={href} className="inline-flex items-center hover:text-brand-blush">{label}</a></li>)}
                {title === "Product" && <li><Link to="/verify" className="inline-flex items-center hover:text-brand-blush">Verify a certificate</Link></li>}
              </ul>
            </div>
          ))}
        </nav>
      </div>
      <p className="mt-12 border-t border-brand-paper/15 pt-6 text-sm">© {new Date().getFullYear()} Qertiva. Design. Generate. Verify.</p>
    </div>
  </footer>
);

export default Footer;
