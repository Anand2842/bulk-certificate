import { ArrowLeft, ArrowRight, FilePlus2, ImageUp, Loader2 } from "lucide-react";
import { useRef } from "react";
import { Link } from "react-router-dom";
import { Brand } from "@/components/Brand";
import { DesignArtwork } from "@/components/DesignGallery";
import { Button } from "@/components/ui/button";
import { certificateDesigns, type CertificateDesign } from "@/lib/certificate-designs";
import { cn } from "@/lib/utils";

type TemplateStartProps = {
  onChoose: (design?: CertificateDesign) => void;
  onUpload: (file: File) => void;
  uploading: boolean;
  workspaceLoading: boolean;
  error: string;
  onRetryWorkspace?: () => void;
};

export function TemplateStart({ onChoose, onUpload, uploading, workspaceLoading, error, onRetryWorkspace }: TemplateStartProps) {
  const fileInput = useRef<HTMLInputElement>(null);

  return (
    <div className="min-h-dvh">
      <header className="border-b bg-card">
        <div className="page-width flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2">
          <Brand />
          <Button asChild size="sm" variant="ghost">
            <Link to="/dashboard?view=templates"><ArrowLeft /> All templates</Link>
          </Button>
        </div>
      </header>
      <main className="page-width space-y-8 pb-10 pt-7 sm:space-y-10 sm:pt-10">
        <section className="grid gap-5 rounded-3xl border border-primary/10 bg-secondary/75 px-5 py-6 sm:p-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-center lg:gap-8 xl:p-10">
          <div>
            <h1 className="max-w-[20ch] text-4xl font-black leading-[1.02] tracking-[-0.045em] sm:text-5xl">Create a template</h1>
            <p className="mt-3 max-w-[43ch] text-sm leading-relaxed text-muted-foreground sm:text-base">
              Choose a design and place reusable fields. You’ll add actual recipient details when you issue certificates.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 lg:block lg:rounded-2xl lg:border lg:bg-card lg:p-5 lg:shadow-sm">
            <h2 className="hidden font-bold lg:block">Have your own design?</h2>
            <p id="background-help" className="sr-only lg:not-sr-only lg:mb-3 lg:mt-1 lg:text-xs lg:leading-relaxed lg:text-muted-foreground">Use an image as your certificate background.</p>
            <input ref={fileInput} type="file" accept="image/*" aria-label="Background image" className="hidden"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) onUpload(file);
              }} />
            <Button variant="outline" className="justify-start bg-card px-3 lg:w-full" aria-describedby="background-help"
              disabled={uploading || workspaceLoading || Boolean(onRetryWorkspace)} onClick={() => fileInput.current?.click()}>
              {uploading ? <Loader2 className="animate-spin" /> : <ImageUp />}
              {uploading ? "Uploading background…" : "Upload background"}
            </Button>
            <Button variant="ghost" className="justify-start px-3 lg:mt-1 lg:w-full" aria-label="Start with a blank page"
              disabled={uploading} onClick={() => onChoose()}>
              <FilePlus2 /> <span className="lg:hidden">Blank page</span><span className="hidden lg:inline">Start with a blank page</span>
            </Button>
            {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
            {onRetryWorkspace && <Button size="sm" variant="ghost" className="mt-1" onClick={onRetryWorkspace}>Retry workspace</Button>}
          </div>
        </section>

        <section aria-labelledby="starter-designs">
          <h2 id="starter-designs" className="mb-4 text-2xl font-extrabold tracking-tight sm:text-3xl">Start with a design</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {certificateDesigns.map((design) => (
              <article key={design.id} className="group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-sm transition-shadow hover:shadow-md">
                <div className={cn("p-4 xl:p-6", design.surface)} aria-hidden="true">
                  <DesignArtwork design={design} className="transition-transform duration-200 group-hover:scale-[1.02] motion-reduce:transition-none" />
                </div>
                <div className="flex flex-1 flex-col items-start gap-3 p-4">
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">{design.category}</p>
                    <h3 className="mt-1 break-words font-bold leading-tight sm:text-lg">{design.name}</h3>
                  </div>
                  <button type="button" onClick={() => onChoose(design)} disabled={uploading}
                    aria-label={`Customize ${design.name}`}
                    className="mt-auto inline-flex min-h-9 items-center gap-1.5 rounded-md text-sm font-bold text-primary after:absolute after:inset-0 disabled:opacity-50">
                    Customize <ArrowRight className="size-4" aria-hidden="true" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
