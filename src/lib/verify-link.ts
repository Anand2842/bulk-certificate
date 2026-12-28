/** QR codes point at the live site, even when a certificate is drawn from a preview or local copy. */
export const verifyOrigin = () => import.meta.env.VITE_SITE_URL ? new URL(import.meta.env.VITE_SITE_URL).origin : window.location.origin;

export function certificateShareLink(origin: string, token: string) {
  return new URL(`/verify/${encodeURIComponent(token)}`, origin).href;
}
