import { DesignArtwork } from "@/components/DesignGallery";
import { ModuleField } from "@/components/ModuleField";
import { certificateDesigns } from "@/lib/certificate-designs";

export default function PublicArtwork() {
  return (
    <>
      <ModuleField />
      <DesignArtwork design={certificateDesigns[2]} className="absolute right-[12%] top-[14%] w-[61%] rotate-12" />
      <DesignArtwork design={certificateDesigns[0]} className="relative z-10 w-[94%] -rotate-6" />
    </>
  );
}
