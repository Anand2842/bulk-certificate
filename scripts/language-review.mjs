// Makes one review pack for each unreviewed Indian language: every design, 50 names and every translated line.
// It also checks that all 50 names fit the certificate and that the bundled font has every letter.
// Usage: node scripts/language-review.mjs   (needs Google Chrome). Packs go to output/language-review.
// The reviewer types corrections into the page and sends back the file its button saves. Make those changes, run
// "npx vitest run src/lib/language-sign-off.test.ts -u", make the pack again and have them approve it.
// Then put their name, the date and the pack's wording fingerprint in supabase/functions/_shared/languages.ts.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { createServer } from "vite";

const root = new URL("../", import.meta.url);
const output = new URL("output/language-review/", root);
const sets = JSON.parse(await readFile(new URL("language-names.json", import.meta.url), "utf8"));
const designs = JSON.parse(await readFile(new URL("src/lib/sector-designs.json", root), "utf8"));
/** Each language with the bundled font that draws it. */
const fonts = { hi: "devanagari", mr: "devanagari", ta: "tamil", te: "telugu", kn: "kannada", ml: "malayalam", bn: "bengali", bho: "devanagari" };
/** 20 given names with each of two family names, 5 long names and 5 that mix in English letters. */
const fifty = ({ given, family, long, mixed }) => [...family.flatMap((last) => given.map((first) => `${first} ${last}`)), ...long, ...mixed];
const escape = (value) => value.replace(/[&<>"]/g, (letter) => `&#${letter.charCodeAt(0)};`);
const base64 = async (path) => (await readFile(new URL(path, root))).toString("base64");

await mkdir(output, { recursive: true });
const server = await createServer({ server: { port: 5198, strictPort: true }, logLevel: "error" });
await server.listen();
const { fingerprint, languageLines, numbered } = await server.ssrLoadModule("/scripts/language-lines.ts");
/** Kept out of the public repository, so it is missing from a fresh copy. */
const outreach = numbered(await readFile(new URL("output/launch/1-mail-1-languages.md", root), "utf8").catch(() => ""));
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
await page.goto("http://127.0.0.1:5198/robots.txt");
await page.setContent(`<base href="http://127.0.0.1:5198/">`);
await page.evaluate(() => import("/src/lib/certificate-fonts.css"));

for (const [code, font] of Object.entries(fonts)) {
  const names = fifty(sets[code]);
  assert.equal(new Set(names).size, 50, `${code}: 50 different names`);
  const { name, nativeName, drawn } = await page.evaluate(async ({ code, names }) => {
    const [{ languages }, text, catalogue] = await Promise.all([
      import("/src/lib/verify-languages.ts"), import("/src/lib/certificate-text.ts"), import("/src/lib/certificate-designs.ts"),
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
    const { name, nativeName } = languages.find((language) => language.code === code);
    return { name, nativeName, drawn };
  }, { code, names });

  for (const { value, widest, lines, size } of drawn) {
    assert.ok(widest <= 606.5 && lines <= 2 && size >= 18, `${value}: ${widest.toFixed(0)} wide, ${lines} lines, size ${size}`);
  }

  const lines = languageLines(code);
  const wording = fingerprint(lines);
  const gaps = (value) => (value.match(/\{\{?\w+\}?\}/g) ?? []).sort().join();
  const answer = (id) => `<td contenteditable="true" data-id="${escape(id)}"></td>`;
  let section = 2;
  const table = (heading, list) => {
    for (const { id, english, text } of list) if (english) assert.equal(gaps(text), gaps(english), `${code} ${id}: gaps differ`);
    return `<h2>${++section}. ${heading}</h2><table><tr><th>English, or where it is used</th><th>${name}</th><th>Correct wording, if it needs a change</th></tr>${list
      .map(({ id, english, text }) => `<tr><td>${escape(english || id)}</td><td lang="${code}">${escape(text)}</td>${answer(`${heading} · ${id}`)}</tr>`).join("")}</table>`;
  };
  if (outreach[name]) assert.equal(outreach[name].length, outreach.English.length);
  const mail = (outreach[name] ? outreach.English : []).map((english, index) => ({ id: String(index + 1), english, text: outreach[name][index] }));
  const own = designs.filter(({ lang }) => lang === code);
  const pictures = await Promise.all(own.map(async (design) => `<figure><img alt="${design.id}" src="data:image/jpeg;base64,${await base64(`public/samples/${design.id}.jpg`)}">
<figcaption><b>${design.id}</b></figcaption></figure>`));
  await writeFile(new URL(`${name.toLowerCase()}.html`, output), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Qertiva ${name} review</title>
<style>@font-face{font-family:"Qertiva ${name}";src:url(data:font/woff2;base64,${await base64(`src/assets/noto-sans-${font}.woff2`)});font-weight:100 900}
body{font:16px/1.5 "Qertiva ${name}",Arial,sans-serif;max-width:1000px;margin:32px auto;padding:0 16px;color:#121216}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbb;padding:8px;text-align:left;vertical-align:top;width:33%}tr,figure{break-inside:avoid}
.designs{display:grid;grid-template-columns:1fr 1fr;gap:20px}figure{margin:0}img{width:100%;border:1px solid #ddd}
[contenteditable]{background:#fffbe6;min-width:8em}button{font:inherit;font-weight:700;padding:12px 20px}
.names{display:grid;grid-template-columns:1fr 1fr;gap:12px}.names>div{border:1px solid #ddd;padding:8px;overflow:hidden}.names svg{display:block;width:100%;height:auto}</style>
<h1>${name} (${nativeName}) review</h1>
<p>Please read every line as a ${name} speaker. Is it correct, natural and polite for an official certificate? Where it is not, type a better version in the yellow box beside it. Leave the box empty if the line is right. Words in {curly brackets} are filled in by Qertiva, so keep them.</p>
<table><tr><th>Your full name</th><td contenteditable="true" data-id="Reviewer"></td></tr><tr><th>Date</th><td contenteditable="true" data-id="Date"></td></tr>
<tr><th>Is every line right, with no changes? Yes or no</th><td contenteditable="true" data-id="Approved"></td></tr></table>
<p>When you finish, press <b>Save my answers</b> at the end of this page and send us the file. Closing the page before that loses your answers.</p>
<h2>1. How the designs look (${own.length})</h2><div class="designs">${pictures.join("")}</div>
<h2>2. Fifty names, exactly as a certificate prints them</h2><p>Look for wrong joined letters, missing marks or odd line breaks. Small grey text is what was typed. If one is wrong, write its number and what is wrong here:</p><table><tr>${answer("Names")}</tr></table>
<div class="names">${drawn.map(({ value, svg }, index) => `<div><small style="color:#666">${index + 1}. ${escape(value)}</small>${svg}</div>`).join("")}</div>
${Object.entries(lines).map(([heading, list]) => table(heading, list)).join("")}${mail.length ? table("Outreach mail", mail) : ""}
<p style="margin:32px 0"><button>Save my answers</button></p>
<script>document.querySelector("button").onclick = () => {
  const answers = [...document.querySelectorAll("[data-id]")].filter((box) => box.textContent.trim()).map((box) => box.dataset.id + ": " + box.textContent.trim());
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([["Qertiva ${name} review", "Wording fingerprint: ${wording}", ...answers].join("\\n") + "\\n"], { type: "text/plain" }));
  link.download = "qertiva-${name.toLowerCase()}-answers.txt";
  link.click();
};</script></html>`);
  console.log(`${name}: ${own.length} designs, ${names.length} names fit (smallest size ${Math.min(...drawn.map(({ size }) => size)).toFixed(1)}), ${Object.values(lines).flat().length + mail.length} lines`);
}
process.exit(0); // Closing Chrome can wait forever on a font connection.
