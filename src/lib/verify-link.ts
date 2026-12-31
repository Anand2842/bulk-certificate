/** QR codes point at the live site, even when a certificate is drawn from a preview or local copy. */
export const verifyOrigin = () => import.meta.env.VITE_SITE_URL ? new URL(import.meta.env.VITE_SITE_URL).origin : window.location.origin;

/** Kept for good, even after the site moves to its own domain, because printed QR codes point at it. */
const FIRST_ADDRESS = "https://qertiva.vercel.app";

/** The address printed inside new QR codes. Those last for life, so a temporary hosting address is refused. */
export function issuingOrigin() {
  const origin = verifyOrigin();
  if (origin !== FIRST_ADDRESS && new URL(origin).hostname.endsWith(".vercel.app")) {
    throw new Error("Certificates cannot be issued from this temporary address, because their QR codes must keep working. Nothing was issued.");
  }
  return origin;
}

export function certificateShareLink(origin: string, token: string) {
  return new URL(`/verify/${encodeURIComponent(token)}`, origin).href;
}
