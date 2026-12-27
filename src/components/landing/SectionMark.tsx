import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Chapter marker: a QR finder square and a mono label. */
export function SectionMark({ number, children, className }: { number?: string; children: ReactNode; className?: string }) {
  return (
    <p className={cn("mb-5 flex items-center gap-3.5 font-mono text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground", className)}>
      <svg viewBox="0 0 100 100" aria-hidden="true" className="size-[22px] shrink-0">
        <rect x="6" y="6" width="88" height="88" rx="20" fill="none" stroke="currentColor" strokeWidth="13" />
        <rect x="33" y="33" width="34" height="34" rx="8" className="fill-brand-red" />
      </svg>
      <span>{number && `${number} · `}{children}</span>
    </p>
  );
}
