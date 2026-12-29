import { useState } from "react";
import { ArrowUpRight, FileBadge } from "lucide-react";
import { Link } from "react-router-dom";
import CertificatePreview from "@/components/CertificatePreview";
import { builtInIssuanceTemplate, designGroups, designSignupPath, templateFamilies, type CertificateDesign, type SavedDesign } from "@/lib/certificate-designs";
import { certificatePage } from "@/lib/certificate-page";
import { cn } from "@/lib/utils";

export function DesignArtwork({ design, className, qrDataUrl, instant }: { design: CertificateDesign; className?: string; qrDataUrl?: string; instant?: boolean }) {
  const template = builtInIssuanceTemplate(design);
  return (
    <figure aria-label={`${design.name} sample`} className={cn("overflow-hidden rounded-sm shadow-[0_10px_24px_#12121629]", className)}>
      <CertificatePreview
        template={template}
        fields={design.fields}
        recipientName={design.sampleName}
        recipientData={design.sampleData}
        orgName="Example issuer"
        certificateId={qrDataUrl ? "QRT-2026-SAMPLE" : undefined}
        qrDataUrl={qrDataUrl}
        instant={instant}
      />
    </figure>
  );
}

export function SavedDesignArtwork({ design }: { design: SavedDesign }) {
  const { width, height } = certificatePage(design.width_px, design.height_px);
  return (
    <div className="grid w-full place-items-center overflow-hidden rounded-sm bg-card text-primary shadow-sm" style={{ aspectRatio: width / height }}>
      {design.background_url
        ? <img src={design.background_url} alt="" loading="lazy" className="h-full w-full object-cover" />
        : <FileBadge className="size-12 opacity-50" aria-hidden="true" />}
    </div>
  );
}

export function DesignGroupPicker({ group, onGroup }: { group: string; onGroup: (group: string) => void }) {
  return (
    <div role="group" aria-label="Kind of design" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2 sm:mx-0 sm:flex-wrap sm:px-0">
      {designGroups.map(({ id, label }) => (
        <button key={id} type="button" aria-pressed={group === id} onClick={() => onGroup(id)}
          className="min-h-11 shrink-0 rounded-full border-[1.5px] bg-card px-4 text-sm font-bold text-muted-foreground hover:border-foreground hover:text-foreground aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background">
          {label}
        </button>
      ))}
    </div>
  );
}

export function DesignLibrary({ publicSite }: { publicSite?: boolean }) {
  const [group, setGroup] = useState(designGroups[0].id);
  return (
    <div className="space-y-4">
      <DesignGroupPicker group={group} onGroup={setGroup} />
      <DesignGallery publicSite={publicSite} designs={designGroups.find(({ id }) => id === group)!.designs} />
    </div>
  );
}

export function DesignGallery({ publicSite = false, designs = templateFamilies }: { publicSite?: boolean; designs?: CertificateDesign[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {designs.map((design) => (
        <Link key={design.id} to={publicSite ? designSignupPath(design.id) : `/generate?design=${design.id}`}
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
