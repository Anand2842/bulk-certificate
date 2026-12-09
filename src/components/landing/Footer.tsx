import { Link } from "react-router-dom";
import { Brand } from "@/components/Brand";

const Footer = () => (
  <footer className="border-t bg-card">
    <div className="page-width flex flex-wrap items-center justify-between gap-4 py-7">
      <Brand />
      <nav aria-label="Footer navigation" className="flex flex-wrap gap-x-4 text-sm font-medium text-muted-foreground [&_a]:inline-flex [&_a]:items-center">
        <a href="#templates" className="hover:text-primary">Templates</a>
        <a href="#pricing" className="hover:text-primary">Pricing</a>
        <a href="#faq" className="hover:text-primary">FAQ</a>
        <Link to="/verify" className="hover:text-primary">Verify certificate</Link>
        <a href="mailto:support@certifypro.app" className="hover:text-primary">Contact support</a>
      </nav>
    </div>
  </footer>
);

export default Footer;
