/** The website's address, used in every link a function sends. A new domain needs only the SITE_URL secret. */
export const siteUrl = () => (Deno.env.get("SITE_URL") || "https://qertiva.vercel.app").replace(/\/+$/, "");
