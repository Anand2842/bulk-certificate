// Runs after "vite build". Writes the public pages in src/site as plain HTML, puts a readable
// copy of the home page into index.html, and writes the sitemap. See src/site/entry.tsx.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { build } from "vite";

const root = new URL("../", import.meta.url);
const dist = new URL("dist/", root);
const ssr = new URL("dist-ssr/", root);

await rm(ssr, { recursive: true, force: true });
await build({ logLevel: "warn", build: { ssr: "src/site/entry.tsx", outDir: "dist-ssr", copyPublicDir: false }, ssr: { noExternal: true } });

const site = (process.env.VITE_SITE_URL || "http://localhost:4173").replace(/\/$/, ""); // vite.config.ts fills this in on Vercel.
// Some modules read these when they load. Nothing here signs in or stores anything.
globalThis.window = { location: { hash: "", pathname: "/", origin: site, href: `${site}/` } };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { pages, renderPage, renderHome } = await import(new URL("entry.js", ssr));

const escape = (text) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const jsonLd = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
const shell = await readFile(new URL("index.html", dist), "utf8");

function swap(html, pattern, value) {
  if (!pattern.test(html)) throw new Error(`index.html no longer matches ${pattern}`);
  return html.replace(pattern, () => value);
}

function head(html, { title, description, path, image, unlisted }) {
  const url = `${site}${path}`;
  html = swap(html, /<title>.*?<\/title>/, `<title>${escape(title)}</title>\n    ${unlisted ? '<meta name="robots" content="noindex" />' : `<link rel="canonical" href="${url}" />\n    <meta property="og:url" content="${url}" />`}`);
  if (!description) return html;
  for (const name of ['name="description"', 'property="og:description"', 'name="twitter:description"']) html = swap(html, new RegExp(`<meta ${name} content=".*?" />`), `<meta ${name} content="${escape(description)}" />`);
  for (const name of ['property="og:title"', 'name="twitter:title"']) html = swap(html, new RegExp(`<meta ${name} content=".*?" />`), `<meta ${name} content="${escape(title)}" />`);
  if (!image) return html;
  for (const name of ['property="og:image"', 'name="twitter:image"']) html = swap(html, new RegExp(`<meta ${name} content=".*?" />`), `<meta ${name} content="${site}${image}" />`);
  return swap(swap(html, /<meta property="og:image:height" content="\d+" \/>/, '<meta property="og:image:height" content="848" />'),
    /<meta property="og:image:alt" content=".*?" \/>/, `<meta property="og:image:alt" content="${escape(title)}" />`);
}

function structuredData({ faqs, crumbs }) {
  return [
    crumbs && jsonLd({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ name: "Home", path: "/" }, ...crumbs]
      .map(({ name, path }, index) => ({ "@type": "ListItem", position: index + 1, name, item: `${site}${path}` })) }),
    faqs && jsonLd({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqs
      .map(({ question, answer }) => ({ "@type": "Question", name: question, acceptedAnswer: { "@type": "Answer", text: answer } })) }),
  ].filter(Boolean).join("\n");
}

async function write(file, html) {
  await mkdir(new URL("./", file), { recursive: true });
  await writeFile(file, html);
}

/** One file that opens without the site, for whoever has to review it. */
async function standalone(html) {
  const css = html.match(/<link rel="stylesheet"[^>]*href="(\/assets\/[^"]+\.css)"[^>]*>/);
  html = html.replace(css[0], `<style>${await readFile(new URL(`.${css[1]}`, dist), "utf8")}</style>`);
  for (const [, path] of html.matchAll(/src="(\/samples\/[^"]+)"/g)) {
    html = html.replaceAll(`src="${path}"`, `src="data:image/jpeg;base64,${await readFile(new URL(`.${path}`, dist), "base64")}"`);
  }
  return html.replaceAll('href="/', `href="${site}/`).replace(/<body>/, '<body><p style="padding:12px 20px;background:#121216;color:#fff;font-weight:700">Draft for legal review. Not published.</p>');
}

const staticShell = shell.replace(/\s*<script type="module"[\s\S]*?<\/script>/g, "").replace(/\s*<link rel="modulepreload"[^>]*>/g, "");
for (const page of pages) {
  let html = swap(head(staticShell, page), /<!--home-static-->\s*<div id="root"><\/div>/, `${renderPage(page)}\n${structuredData(page)}`);
  if (page.lang) html = swap(html, /<html lang="[^"]+"/, `<html lang="${page.lang}"`);
  if (page.draft) await write(new URL(`drafts${page.path}.html`, ssr), await standalone(html));
  else await write(new URL(`.${page.path}/index.html`, dist), html);
}

// The app's own addresses, listed in vercel.json, open app.html. Vercel answers any other address with 404.html and a 404 status.
const appShell = shell.replace("<!--home-static-->", "");
await write(new URL("404.html", dist), head(appShell, { title: "Qertiva", unlisted: true }));
// A scanned code is looked up while the app is still downloading. First in the head: a script after the stylesheet would wait for it.
const [{ output: [early] }] = await build({ logLevel: "warn", build: { write: false, copyPublicDir: false,
  lib: { entry: "src/early-verify.ts", formats: ["iife"], name: "earlyVerify" } } });
await write(new URL("app.html", dist), swap(head(appShell, { title: "Qertiva", unlisted: true }), /<head>/, `<head>
    <script>${early.code.trim().replace(/<\//g, "<\\/")}</script>
    <style>#early-verify ~ #root { position: absolute; inset: 0 0 auto; visibility: hidden }</style>`));
await write(new URL("verify/index.html", dist), head(appShell, { path: "/verify", title: "Verify a Certificate | Qertiva",
  description: "Check a certificate issued with Qertiva. Enter the code number or scan the QR code to see who issued it, to whom and when." }));

// The app gets ready out of sight behind the readable copy, in the same place, so nothing moves when it takes over.
const home = renderHome();
await write(new URL("index.html", dist), swap(swap(shell, /<\/title>/, `</title>\n    <link rel="canonical" href="${site}/" />\n    <meta property="og:url" content="${site}/" />
    <link rel="preload" href="/designs/signal.png" as="image" fetchpriority="high" />
    <link rel="preload" href="/fonts/cormorant-garamond-italic-latin.woff2" as="font" type="font/woff2" crossorigin />
    <style>#home-static ~ #root { position: absolute; inset: 0 0 auto; visibility: hidden }</style>`),
  /<!--home-static-->/, `<div id="home-static">${home.html}${home.head}</div>
    <script>
      // Someone already signed in goes to the dashboard, so do not show them this page first.
      try {
        if (location.pathname !== "/" || Object.keys(localStorage).some((key) => /^sb-.+-auth-token$/.test(key))) document.getElementById("home-static").remove();
      } catch { /* Storage can be blocked. */ }
    </script>`));

const listed = ["/", "/verify", ...pages.filter(({ unlisted, draft }) => !unlisted && !draft).map(({ path }) => path)];
await writeFile(new URL("sitemap.xml", dist), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${listed.map((path) => `  <url><loc>${site}${path}</loc></url>`).join("\n")}
</urlset>
`);
await writeFile(new URL("robots.txt", dist), `${await readFile(new URL("robots.txt", dist), "utf8")}\nSitemap: ${site}/sitemap.xml\n`);
console.log(`${listed.length} pages in the sitemap, ${pages.filter(({ draft }) => draft).length} held as drafts`);
process.exit(0); // The Supabase client keeps a timer running.
