import { FilePlus2, ImageUp, Loader2, Search } from "lucide-react";
import { DesignArtwork } from "@/components/DesignGallery";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { certificateDesigns, type CertificateDesign } from "@/lib/certificate-designs";
import { backgroundTypes } from "@/lib/certificate-page";
import { cn } from "@/lib/utils";

interface TemplateGalleryProps {
  query: string;
  onSearch: (query: string) => void;
  selectedDesign?: string;
  onChoose: (design?: CertificateDesign) => void;
  onUpload: (file: File) => void;
  uploading: boolean;
  canUpload: boolean;
}

export function TemplateGallery({ query, onSearch, selectedDesign, onChoose, onUpload, uploading, canUpload }: TemplateGalleryProps) {
  const words = query.toLowerCase().trim().split(/\s+/);
  const designs = certificateDesigns.filter((design) => {
    const keywords = [design.name, design.category, design.searchTerms].join(" ").toLowerCase();
    return words.every((word) => keywords.includes(word));
  });

  return (
    <div>
      <div className="sticky top-0 z-10 space-y-3 bg-card pb-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input type="search" aria-label="Search templates" placeholder="Search templates" className="pl-9"
            value={query} onChange={(event) => onSearch(event.target.value)} />
        </div>
        <div className="grid grid-cols-[2fr_3fr] gap-2">
          <Button type="button" size="sm" variant="outline" className="min-h-10 gap-1 px-1.5 text-xs" onClick={() => onChoose()}>
            <FilePlus2 /> Blank page
          </Button>
          <label className={cn("relative flex min-h-10 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full border-[1.5px] border-foreground/25 px-1.5 text-xs font-semibold hover:bg-muted focus-within:ring-2 focus-within:ring-ring lg:text-[11px]",
            (!canUpload || uploading) && "cursor-default opacity-50")}>
            {uploading ? <Loader2 className="size-4 animate-spin" /> : <ImageUp className="size-4 shrink-0 lg:hidden xl:block" />}
            {uploading ? "Uploading…" : "Upload background"}
            <input type="file" accept={backgroundTypes} className="sr-only" disabled={!canUpload || uploading}
              aria-label="Upload background"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) onUpload(file);
              }} />
          </label>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-2">
        {designs.map((design) => (
          <button key={design.id} type="button" aria-pressed={selectedDesign === design.id} onClick={() => onChoose(design)}
            className={cn("group flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card text-left shadow-sm transition hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selectedDesign === design.id && "border-primary bg-secondary ring-1 ring-primary")}>
            <div aria-hidden="true" className={cn("w-full p-2.5", design.surface)}><DesignArtwork design={design} /></div>
            <span className="block px-2.5 py-2 text-xs font-bold leading-snug">{design.name}</span>
          </button>
        ))}
      </div>
      {!designs.length && <p role="status" className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">No templates match your search.</p>}
    </div>
  );
}
