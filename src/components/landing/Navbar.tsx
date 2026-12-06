import { Menu } from "lucide-react";
import { Link } from "react-router-dom";
import { Brand } from "@/components/Brand";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

const links = [
  { href: "#templates", label: "Templates" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#pricing", label: "Pricing" },
];

const Navbar = () => (
  <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
    <div className="page-width flex min-h-16 items-center justify-between gap-4 sm:min-h-[4.5rem]">
      <Brand />
      <nav aria-label="Main navigation" className="hidden items-center gap-5 text-sm font-semibold lg:flex">
        {links.map(({ href, label }) => <a key={href} href={href} className="hover:text-primary">{label}</a>)}
        <Link to="/verify" className="hover:text-primary">Verify certificate</Link>
      </nav>
      <div className="hidden items-center gap-2 lg:flex">
        <Button variant="ghost" asChild><Link to="/login">Sign in</Link></Button>
        <Button asChild><Link to="/login?mode=signup">Create an account</Link></Button>
      </div>
      <div className="flex items-center gap-2 lg:hidden">
        <Button className="hidden sm:inline-flex" size="sm" variant="ghost" asChild><Link to="/verify">Verify certificate</Link></Button>
        <Sheet>
          <SheetTrigger asChild><Button size="icon" variant="outline" aria-label="Open navigation"><Menu /></Button></SheetTrigger>
          <SheetContent aria-describedby={undefined} className="bg-card">
            <SheetTitle>CertifyPro</SheetTitle>
            <nav aria-label="Main navigation" className="mt-6 grid gap-2">
              {links.map(({ href, label }) => <SheetClose key={href} asChild><a href={href} className="rounded-lg px-3 py-2 font-semibold hover:bg-muted">{label}</a></SheetClose>)}
              <SheetClose asChild><Link to="/verify" className="rounded-lg px-3 py-2 font-semibold hover:bg-muted">Verify certificate</Link></SheetClose>
              <Button variant="outline" asChild><Link to="/login">Sign in</Link></Button>
              <Button asChild><Link to="/login?mode=signup">Create an account</Link></Button>
            </nav>
          </SheetContent>
        </Sheet>
      </div>
    </div>
  </header>
);

export default Navbar;
