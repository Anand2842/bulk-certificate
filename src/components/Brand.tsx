import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";

/** The Finder Q. The ring follows the text colour (Ink on Paper, Paper on Ink); the module stays Qertiva Red. */
export function QertivaMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className={cn("size-8 shrink-0", className)}>
      <circle cx="45" cy="45" r="30" fill="none" stroke="currentColor" strokeWidth="15" />
      <rect x="60" y="60" width="30" height="15" rx="7.5" transform="rotate(45 60 60)" fill="#E4002B" />
    </svg>
  );
}

export function Brand() {
  return (
    <Link to="/" aria-label="Qertiva home" className="inline-flex min-h-11 w-fit items-center gap-2 rounded-md font-heading text-2xl font-semibold leading-none tracking-[-0.02em]">
      <QertivaMark />
      <span>qertiva<span className="text-brand-red">.</span></span>
    </Link>
  );
}
