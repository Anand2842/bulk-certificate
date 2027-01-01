import { useEffect, useState } from "react";
import { buildQrDataUrl } from "@/lib/certificate-html-renderer";

/** A real, scannable code. It opens the public verification page, or the path it is given. */
export function useSampleQr(path = "/verify", margin?: number) {
  const [sampleQr, setSampleQr] = useState<string>();

  useEffect(() => {
    let active = true;
    void buildQrDataUrl(new URL(path, window.location.origin).href, margin)
      .then((url) => { if (active) setSampleQr(url); }, () => {});
    return () => { active = false; };
  }, [path, margin]);

  return sampleQr;
}
