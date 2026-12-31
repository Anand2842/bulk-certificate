import { lazy, Suspense, useEffect, useRef, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { Brand } from "@/components/Brand";

// Kept out of the verification page, which has to open quickly on a phone.
const PublicArtwork = lazy(() => import("@/components/PublicArtwork"));

/** `brand` replaces Qertiva's logo in the header, for issuers whose plan shows only their own name. */
export function PublicLayout({ children, artwork = false, brand = <Brand />, verifyLabel = "Verify a certificate" }: { children: ReactNode; artwork?: boolean; brand?: ReactNode; verifyLabel?: string }) {
  const { state } = useLocation();
  const main = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!state?.focusHeading) return;
    const heading = main.current?.querySelector("h1");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    }
  }, [state]);

  return (
    <div className="min-h-screen">
      <header className="border-b bg-card">
        <div className="page-width flex min-h-16 items-center justify-between gap-3">
          {brand}
          <Link to="/verify" className="rounded-md px-2 py-2 text-sm font-semibold text-primary">{verifyLabel}</Link>
        </div>
      </header>
      <main ref={main} className={`page-width py-8 sm:py-14 ${artwork ? "lg:grid lg:grid-cols-[1fr_1.1fr] lg:items-stretch lg:gap-6" : ""}`}>
        <div className={`flex items-center justify-center ${artwork ? "" : "mx-auto max-w-2xl"}`}>
          <div className="workspace-panel w-full max-w-[34rem] p-5 shadow-sm sm:p-10">
            {children}
          </div>
        </div>
        {artwork && (
          <div className="relative hidden min-h-[32rem] items-center justify-center overflow-hidden rounded-[32px] bg-brand-ink p-12 lg:flex">
            <Suspense fallback={null}><PublicArtwork /></Suspense>
          </div>
        )}
      </main>
    </div>
  );
}

export const IssuerBrand = ({ name, logo }: { name: string; logo?: string | null }) => (
  <span className="flex min-w-0 items-center gap-2 font-extrabold">
    {logo && <img src={logo} alt="" className="size-8 shrink-0 rounded object-contain" />}
    <span className="truncate">{name}</span>
  </span>
);
