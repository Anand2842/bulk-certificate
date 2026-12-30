import { useEffect, useState } from "react";
import { buildQrDataUrl } from "@/lib/certificate-html-renderer";

/** A real, scannable code that opens the public verification page. */
export function useSampleQr() {
  const [sampleQr, setSampleQr] = useState<string>();

  useEffect(() => {
    let active = true;
    void buildQrDataUrl(new URL("/verify", window.location.origin).href)
      .then((url) => { if (active) setSampleQr(url); }, () => {});
    return () => { active = false; };
  }, []);

  return sampleQr;
}
