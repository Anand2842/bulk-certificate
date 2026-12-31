import { lazy, Suspense, useState } from "react";
import { Eye } from "lucide-react";
import ErrorBoundary from "@/components/ErrorBoundary";
import { Button } from "@/components/ui/button";

// Fetched when it is opened, so the pages that offer it stay light.
const BrandingPreview = lazy(() => import("@/components/BrandingPreview"));

/** Shows a certificate, its verification page and its email as each plan delivers them. */
export function BrandingByPlan() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Button variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}><Eye aria-hidden="true" /> {open ? "Close the preview" : "See the branding on each plan"}</Button>
      {open && (
        <ErrorBoundary fallback={<p role="alert" className="mt-4 text-sm text-destructive">Could not open the preview. Reload the page and try again.</p>}>
          <Suspense fallback={<p role="status" className="mt-4 text-sm text-muted-foreground">Opening the preview…</p>}><BrandingPreview /></Suspense>
        </ErrorBoundary>
      )}
    </div>
  );
}
