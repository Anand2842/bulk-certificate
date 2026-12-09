import { useEffect, useRef, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { Brand } from "@/components/Brand";
import { DesignArtwork } from "@/components/DesignGallery";
import { certificateDesigns } from "@/lib/certificate-designs";

export function PublicLayout({ children, artwork = false }: { children: ReactNode; artwork?: boolean }) {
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
          <Brand />
          <Link to="/verify" className="rounded-md px-2 py-2 text-sm font-semibold text-primary">Verify certificate</Link>
        </div>
      </header>
      <main ref={main} className={`page-width py-8 sm:py-14 ${artwork ? "lg:grid lg:grid-cols-[1fr_1.1fr] lg:items-stretch lg:gap-6" : ""}`}>
        <div className={`flex items-center justify-center ${artwork ? "" : "mx-auto max-w-2xl"}`}>
          <div className="workspace-panel w-full max-w-[34rem] p-5 shadow-sm sm:p-10">
            {children}
          </div>
        </div>
        {artwork && (
          <div className="studio-grid relative hidden min-h-[32rem] items-center justify-center overflow-hidden rounded-3xl bg-[#e8dfff] p-12 lg:flex">
            <div className="absolute -right-12 -top-16 size-64 rounded-full bg-[#d9cafb]" aria-hidden="true" />
            <div className="absolute -bottom-24 -left-16 size-72 rounded-full bg-[#d9cafb]" aria-hidden="true" />
            <DesignArtwork design={certificateDesigns[2]} className="absolute right-[12%] top-[14%] w-[61%] rotate-12" />
            <DesignArtwork design={certificateDesigns[0]} className="relative z-10 w-[94%] -rotate-6" />
          </div>
        )}
      </main>
    </div>
  );
}
