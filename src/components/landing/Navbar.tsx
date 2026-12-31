import { useEffect, useRef, useState } from "react";
import { ArrowDownRight, ArrowRight, Menu, ScanLine } from "lucide-react";
import { Link } from "react-router-dom";
import { Brand } from "@/components/Brand";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { audiences } from "./audiences";

const sectionLinks = [
  { id: "templates", label: "Templates" },
  { id: "bulk", label: "Bulk QR" },
  { id: "verification", label: "Verification" },
  { id: "print-desk", label: "Print Desk" },
  { id: "features", label: "Features" },
  { id: "pricing", label: "Pricing" },
  { id: "faq", label: "FAQ" },
];

export default function Navbar() {
  const pendingSection = useRef<string | null>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > window.innerHeight * 0.72);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  return (
    <header className={cn("fixed inset-x-0 top-0 z-40 border-b transition-colors duration-300",
      scrolled ? "bg-background/95 backdrop-blur" : "border-transparent bg-brand-ink text-brand-paper")}>
      <div className="page-width flex min-h-[4.5rem] items-center justify-between gap-2 [&>a]:shrink-0">
        <Brand />
        <nav aria-label="Main navigation" className="hidden items-center gap-3.5 whitespace-nowrap text-sm font-bold lg:flex xl:gap-6 xl:text-[0.95rem]">
          {sectionLinks.map(({ id, label }) => (
            <a key={id} href={`#${id}`} className="inline-flex items-center rounded-sm underline-offset-8 hover:underline">{label}</a>
          ))}
        </nav>
        <div className="flex items-center gap-1.5 sm:gap-2">
          <Button variant="ghost" asChild className="hidden lg:inline-flex lg:px-2.5 xl:px-4"><Link to="/verify">Verify<span className="-ml-1 hidden xl:inline">a certificate</span></Link></Button>
          <Button variant="ghost" asChild className="hidden lg:inline-flex lg:px-2.5 xl:px-4"><Link to="/login">Sign in</Link></Button>
          <Button asChild><Link to="/login?mode=signup">Start free</Link></Button>
          <Sheet>
            <SheetTrigger asChild>
              <Button size="icon" variant="ghost" className="lg:hidden [&_svg]:size-5" aria-label="Open navigation menu">
                <Menu aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <SheetContent aria-describedby={undefined} overlayClassName="bg-brand-ink/60"
              className="landing-menu w-[min(88vw,23rem)] overflow-y-auto bg-background px-5 py-5"
              onCloseAutoFocus={(event) => {
                const id = pendingSection.current;
                pendingSection.current = null;
                const heading = id && document.getElementById(id);
                if (!heading) return;
                event.preventDefault();
                heading.focus({ preventScroll: true });
                heading.scrollIntoView({ block: "start" });
              }}>
              <SheetTitle className="flex min-h-11 items-center text-2xl font-semibold">Menu</SheetTitle>
              <nav aria-label="Main navigation" className="mt-4 grid">
                {sectionLinks.map(({ id, label }) => (
                  <SheetClose key={id} asChild>
                    <a href={`#${id}`} onClick={() => { pendingSection.current = id; }}
                      className="flex min-h-12 items-center rounded-lg px-2 font-bold hover:bg-muted">
                      {label} <ArrowDownRight className="ml-auto size-4 text-primary" aria-hidden="true" />
                    </a>
                  </SheetClose>
                ))}
                <div className="my-3 border-t" />
                {audiences.map(({ id, label, icon: Icon }) => (
                  <SheetClose key={id} asChild>
                    <a href={`#${id}`} onClick={() => { pendingSection.current = id; }}
                      className="flex min-h-11 items-center gap-3 rounded-lg px-2 text-sm font-medium hover:bg-muted">
                      <Icon className="size-[18px]" aria-hidden="true" /> {label}
                    </a>
                  </SheetClose>
                ))}
                <div className="my-3 border-t" />
                <SheetClose asChild>
                  <Link to="/verify" state={{ focusHeading: true }} className="flex min-h-11 items-center justify-between rounded-lg px-2 text-sm font-bold hover:bg-muted">
                    Verify a certificate <ScanLine className="size-4 text-primary" aria-hidden="true" />
                  </Link>
                </SheetClose>
                <SheetClose asChild>
                  <Link to="/login" state={{ focusHeading: true }} className="mt-3 flex min-h-11 items-center justify-between rounded-full bg-foreground px-5 text-sm font-bold text-background">
                    Sign in <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </SheetClose>
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
