import { ArrowUpRight, FileBadge } from "lucide-react";
import { Link } from "react-router-dom";
import CertificatePreview from "@/components/CertificatePreview";
import { certificateDesigns, designSettings, type CertificateDesign, type SavedDesign } from "@/lib/certificate-designs";
import { cn } from "@/lib/utils";

export function DesignArtwork({ design, className }: { design: CertificateDesign; className?: string }) {
  return (
    <figure aria-label={`${design.name} sample`} className={cn("overflow-hidden rounded-sm shadow-[0_10px_24px_#241b3c29]", className)}>
      <CertificatePreview
        template={{
          ...designSettings, background_url: design.artwork,
          logo_url: null, signature_url: null, seal_url: null,
          logo_x: 0, logo_y: 0, logo_width: 0, logo_height: 0,
          signature_x: 0, signature_y: 0, signature_width: 0, signature_height: 0,
          seal_x: 0, seal_y: 0, seal_width: 0, seal_height: 0,
        }}
        fields={design.fields}
        recipientName={design.sampleName}
        recipientData={design.sampleData}
        orgName="Example issuer"
      />
    </figure>
  );
}

export function SavedDesignArtwork({ design }: { design: SavedDesign }) {
  return (
    <div className="grid aspect-[1.415/1] w-full place-items-center overflow-hidden rounded-sm bg-card text-primary shadow-sm">
      {design.background_url
        ? <img src={design.background_url} alt="" loading="lazy" className="h-full w-full object-cover" />
        : <FileBadge className="size-12 opacity-50" aria-hidden="true" />}
    </div>
  );
}

export function DesignGallery({ publicSite = false }: { publicSite?: boolean }) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {certificateDesigns.map((design) => (
        <Link key={design.id} to={publicSite ? `/login?mode=signup&design=${design.id}` : `/generate?design=${design.id}`}
          className="group min-w-0 overflow-hidden rounded-2xl border bg-card transition-shadow hover:shadow-md">
          <div className={cn("px-5 py-5 sm:p-4 xl:p-6", design.surface)}><DesignArtwork design={design} /></div>
          <div className="flex items-center justify-between gap-2 p-4">
            <div>
              <h3 className="font-bold leading-tight">{design.name}</h3>
              <p className="mt-1 text-xs text-muted-foreground">{design.category}</p>
            </div>
            <ArrowUpRight className="size-4 shrink-0 text-primary transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
          </div>
        </Link>
      ))}
    </div>
  );
}
