import { useRef } from "react";
import { ArrowDownRight, ArrowRight, Menu, ScanLine } from "lucide-react";
import { Link } from "react-router-dom";
import { Brand } from "@/components/Brand";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { audiences } from "./audiences";

const sectionLinks = [
  { id: "templates", label: "Templates" },
  { id: "how-it-works", label: "How it works" },
  { id: "pricing", label: "Pricing" },
];

export default function Navbar() {
  const pendingSection = useRef<string | null>(null);

  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
      <div className="page-width flex min-h-16 items-center justify-between gap-2 sm:min-h-[4.5rem] [&>a]:shrink-0">
        <Brand />
        <nav aria-label="Main navigation" className="hidden items-center gap-4 text-sm font-semibold xl:flex">
          {[...audiences, ...sectionLinks].map(({ id, label }) => (
            <a key={id} href={`#${id}`} className="inline-flex items-center rounded-sm hover:text-primary">{label}</a>
          ))}
          <Link to="/verify" className="inline-flex items-center rounded-sm hover:text-primary">Verify certificate</Link>
        </nav>
        <div className="flex items-center gap-1.5 sm:gap-2">
          <Button variant="ghost" asChild className="hidden xl:inline-flex"><Link to="/login">Sign in</Link></Button>
          <Button asChild className="h-11 rounded-xl px-3.5 font-bold sm:px-5"><Link to="/login?mode=signup">Start free</Link></Button>
          <Sheet>
            <SheetTrigger asChild>
              <Button size="icon" variant="ghost" className="size-11 rounded-xl xl:hidden [&_svg]:size-5" aria-label="Open navigation menu">
                <Menu aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <SheetContent aria-describedby={undefined} overlayClassName="bg-[#231331]/45"
              className="landing-menu w-[min(88vw,23rem)] overflow-y-auto bg-card px-5 py-5"
              onCloseAutoFocus={(event) => {
                const id = pendingSection.current;
                pendingSection.current = null;
                const heading = id && document.getElementById(id);
                if (!heading) return;
                event.preventDefault();
                heading.focus({ preventScroll: true });
                heading.scrollIntoView({ block: "start" });
              }}>
              <SheetTitle className="flex min-h-11 items-center text-xl font-extrabold tracking-tight">Menu</SheetTitle>
              <nav aria-label="Main navigation" className="mt-4 grid">
                {audiences.map(({ id, label, icon: Icon, color }) => (
                  <SheetClose key={id} asChild>
                    <a href={`#${id}`} onClick={() => { pendingSection.current = id; }}
                      className="flex min-h-14 items-center gap-3 rounded-lg px-2 font-bold hover:bg-muted">
                      <span className={`grid size-9 place-items-center rounded-lg ${color}`}><Icon className="size-[18px]" aria-hidden="true" /></span>
                      {label} <ArrowDownRight className="ml-auto size-4 text-primary" aria-hidden="true" />
                    </a>
                  </SheetClose>
                ))}
                <div className="my-3 border-t" />
                {sectionLinks.map(({ id, label }) => (
                  <SheetClose key={id} asChild>
                    <a href={`#${id}`} onClick={() => { pendingSection.current = id; }}
                      className="flex min-h-11 items-center rounded-lg px-2 text-sm font-semibold hover:bg-muted">
                      {label}
                    </a>
                  </SheetClose>
                ))}
                <SheetClose asChild>
                  <Link to="/verify" state={{ focusHeading: true }} className="flex min-h-11 items-center justify-between rounded-lg px-2 text-sm font-semibold hover:bg-muted">
                    Verify certificate <ScanLine className="size-4 text-primary" aria-hidden="true" />
                  </Link>
                </SheetClose>
                <SheetClose asChild>
                  <Link to="/login" state={{ focusHeading: true }} className="mt-3 flex min-h-11 items-center justify-between rounded-xl bg-secondary px-3 text-sm font-bold text-secondary-foreground hover:bg-accent">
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
