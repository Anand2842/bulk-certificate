// Makes one review pack for each unreviewed Indian language: every design, 50 names and every translated line.
// It also checks that all 50 names fit the certificate and that the bundled font has every letter.
// Usage: node scripts/language-review.mjs   (needs Google Chrome). Packs go to output/language-review.
// After a native speaker approves a pack, put their name and the date in supabase/functions/_shared/languages.ts.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { createServer } from "vite";

const root = new URL("../", import.meta.url);
const output = new URL("output/language-review/", root);
const sets = JSON.parse(await readFile(new URL("language-names.json", import.meta.url), "utf8"));
const designs = JSON.parse(await readFile(new URL("src/lib/sector-designs.json", root), "utf8"));
/** The numbered lines under each language's heading. */
const numbered = (text) => Object.fromEntries(text.split(/^## /m).slice(1)
  .map((section) => [section.split("\n")[0], [...section.matchAll(/^\d+\. (.+)$/gm)].map(([, line]) => line)]));
const replies = numbered(await readFile(new URL("docs/support-replies.md", root), "utf8"));
/** Kept out of the public repository, so it is missing from a fresh copy. */
const outreach = numbered(await readFile(new URL("output/launch/1-mail-1-languages.md", root), "utf8").catch(() => ""));
/** Each language with the bundled font that draws it. */
const fonts = { hi: "devanagari", mr: "devanagari", ta: "tamil", te: "telugu", kn: "kannada", ml: "malayalam" };
/** 20 given names with each of two family names, 5 long names and 5 that mix in English letters. */
const fifty = ({ given, family, long, mixed }) => [...family.flatMap((last) => given.map((first) => `${first} ${last}`)), ...long, ...mixed];
const escape = (value) => value.replace(/[&<>"]/g, (letter) => `&#${letter.charCodeAt(0)};`);
const base64 = async (path) => (await readFile(new URL(path, root))).toString("base64");

await mkdir(output, { recursive: true });
const server = await createServer({ server: { port: 5198, strictPort: true }, logLevel: "error" });
await server.listen();
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
await page.goto("http://127.0.0.1:5198/robots.txt");
await page.setContent(`<base href="http://127.0.0.1:5198/">`);
await page.evaluate(() => import("/src/lib/certificate-fonts.css"));

for (const [code, font] of Object.entries(fonts)) {
  const names = fifty(sets[code]);
  assert.equal(new Set(names).size, 50, `${code}: 50 different names`);
  const { name, nativeName, english, verify, delivery, drawn } = await page.evaluate(async ({ code, names }) => {
    const [verifyWords, deliveryWords, text, catalogue] = await Promise.all([
      import("/src/lib/verify-languages.ts"), import("/supabase/functions/_shared/delivery-languages.ts"),
      import("/src/lib/certificate-text.ts"), import("/src/lib/certificate-designs.ts"),
    ]);
    await text.loadCertificateTextFonts(names.join(" "));
    const field = [...catalogue.certificateDesigns, ...catalogue.unreviewedDesigns].find(({ id }) => id === "skills-tamil").fields[0];
    const drawn = names.map((value) => {
      const layout = text.layoutCertificateText(value, {
        fontSize: field.font_size, fontWeight: field.font_weight, maxWidth: field.max_width,
        fitMode: field.fit_mode, minFontSize: field.min_font_size, maxLines: field.max_lines,
      });
      const svg = text.createCertificateTextSvg(layout, "center");
      svg.setAttribute("viewBox", `-4 -14 ${layout.width + 8} ${layout.height + 28}`); // lets the pack scale a name without cutting it
      return { value, svg: svg.outerHTML, size: layout.fontSize, lines: layout.lines.length, widest: Math.max(...layout.lines.map(({ width }) => width)) };
    });
    const { name, nativeName } = verifyWords.languages.find((language) => language.code === code);
    return { name, nativeName, drawn, english: { verify: verifyWords.verifyText("en"), delivery: deliveryWords.deliveryText("en") },
      verify: verifyWords.verifyText(code), delivery: deliveryWords.deliveryText(code) };
  }, { code, names });

  for (const { value, widest, lines, size } of drawn) {
    assert.ok(widest <= 606.5 && lines <= 2 && size >= 18, `${value}: ${widest.toFixed(0)} wide, ${lines} lines, size ${size}`);
  }

  const flat = (value, path = []) => typeof value === "string" ? [[path.join(" · "), value]] : Object.entries(value).flatMap(([key, item]) => flat(item, [...path, key]));
  const gaps = (value) => (value.match(/\{\{?\w+\}?\}/g) ?? []).sort().join();
  const table = (heading, from, to) => {
    const translated = Object.fromEntries(flat(to));
    const rows = flat(from).filter(([key]) => !key.startsWith("results · expired"));
    for (const [key, value] of rows) assert.equal(gaps(translated[key]), gaps(value), `${code} ${key}: gaps differ`);
    return `<h2>${heading}</h2><table><tr><th>English</th><th>${name}</th><th>OK, or the correct wording</th></tr>${rows
      .map(([key, value]) => `<tr><td>${escape(value)}</td><td lang="${code}">${escape(translated[key])}</td><td></td></tr>`).join("")}</table>`;
  };
  assert.equal(replies[name].length, replies.English.length);
  assert.equal(outreach[name]?.length, outreach.English?.length);
  const own = designs.filter(({ lang }) => lang === code);
  const pictures = await Promise.all(own.map(async (design) => `<figure><img alt="${design.id}" src="data:image/jpeg;base64,${await base64(`public/samples/${design.id}.jpg`)}">
    <figcaption><b>${design.id}</b><br>${[design.title, design.intro, design.line, design.sampleDetail].map(escape).join("<br>")}<br>OK / change: ______________________</figcaption></figure>`));
  await writeFile(new URL(`${name.toLowerCase()}.html`, output), `<!doctype html><html lang="en"><meta charset="utf-8"><title>Qertiva ${name} review</title>
<style>@font-face{font-family:"Qertiva ${name}";src:url(data:font/woff2;base64,${await base64(`src/assets/noto-sans-${font}.woff2`)});font-weight:100 900}
body{font:16px/1.5 "Qertiva ${name}",Arial,sans-serif;max-width:1000px;margin:32px auto;padding:0 16px;color:#121216}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbb;padding:8px;text-align:left;vertical-align:top;width:33%}tr,figure{break-inside:avoid}
.designs{display:grid;grid-template-columns:1fr 1fr;gap:20px}figure{margin:0}img{width:100%;border:1px solid #ddd}
.names{display:grid;grid-template-columns:1fr 1fr;gap:12px}.names>div{border:1px solid #ddd;padding:8px;overflow:hidden}.names svg{display:block;width:100%;height:auto}</style>
<h1>${name} (${nativeName}) review</h1>
<p>Please read every line as a ${name} speaker. Is it correct, natural and polite for an official certificate? Write a better version wherever it is not. Words in {curly brackets} are filled in by Qertiva.</p>
<p>Reviewer’s full name: ______________________ &nbsp; Date: ______________ &nbsp; Approved: yes / no</p>
<h2>1. Certificate designs (${own.length})</h2><div class="designs">${pictures.join("")}</div>
<h2>2. Fifty names, exactly as a certificate prints them</h2><p>Look for wrong joined letters, missing marks or odd line breaks. Small grey text is what was typed.</p>
<div class="names">${drawn.map(({ value, svg }, index) => `<div><small style="color:#666">${index + 1}. ${escape(value)}</small>${svg}</div>`).join("")}</div>
${table("3. Verification page and offer card", english.verify, verify)}${table("4. Emails and WhatsApp", english.delivery, delivery)}${table("5. Support replies", replies.English, replies[name])}${outreach.English ? table("6. Outreach mail", outreach.English, outreach[name]) : ""}</html>`);
  console.log(`${name}: ${own.length} designs, ${names.length} names fit (smallest size ${Math.min(...drawn.map(({ size }) => size)).toFixed(1)}), ${flat(verify).length + flat(delivery).length + replies[name].length + (outreach[name]?.length ?? 0)} lines`);
}
process.exit(0); // Closing Chrome can wait forever on a font connection.
