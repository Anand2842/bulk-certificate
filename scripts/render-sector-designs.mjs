// Draws the background artwork for src/lib/sector-designs.json into public/designs/sectors.
// Usage: node scripts/render-sector-designs.mjs   (needs Google Chrome and a connection for the fonts)
// Certificates already issued keep pointing at these files. Give a changed design a new id instead of redrawing it.
import { readFile, mkdir, access } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as icons from "lucide-react";
import { chromium } from "playwright";

const root = new URL("../", import.meta.url);
const designs = JSON.parse(await readFile(new URL("src/lib/sector-designs.json", root), "utf8"));
const output = new URL("public/designs/sectors/", root);
const redraw = process.argv.includes("--redraw");
const width = 842;
const height = 595;

const mix = (color, share, base = "#ffffff") => `color-mix(in srgb, ${color} ${share}%, ${base})`;
const corners = (draw) => [[0, 0, 0], [width, 0, 90], [width, height, 180], [0, height, 270]]
  .map(([x, y, turn]) => `<g transform="translate(${x} ${y}) rotate(${turn})">${draw}</g>`).join("");

function rosette(cx, cy, radius, petals, color) {
  return Array.from({ length: 9 }, (_, ring) => {
    const points = Array.from({ length: 361 }, (_, step) => {
      const angle = step * Math.PI / 180;
      const distance = radius * (0.72 + ring * 0.03 + 0.12 * Math.sin(petals * angle + ring * 0.5));
      return `${(cx + distance * Math.cos(angle)).toFixed(1)},${(cy + distance * Math.sin(angle)).toFixed(1)}`;
    });
    return `<polygon points="${points.join(" ")}" fill="none" stroke="${color}" stroke-width=".7"/>`;
  }).join("");
}

/** Each family has its own paper, ink and ornament. */
const families = {
  signal: ({ accent }) => ({
    paper: "#FAF6F0", ink: "#121216", muted: "#55555E",
    art: `<rect width="${width}" height="12" fill="${accent}"/>
      ${[[16, 28, 0], [width - 16, 28, 90], [width - 16, height - 14, 180], [16, height - 14, 270]].map(([x, y, turn]) => `<path transform="translate(${x} ${y}) rotate(${turn})" d="M0 42V12A12 12 0 0 1 12 0H42" fill="none" stroke="${accent}" stroke-width="3.5" stroke-linecap="round"/>`).join("")}
      <rect x="16" y="28" width="${width - 32}" height="${height - 42}" rx="12" fill="none" stroke="${mix(accent, 22, "#FAF6F0")}" stroke-width="1"/>`,
  }),
  heritage: ({ accent }) => ({
    paper: "#FBF6EC", ink: "#33291A", muted: "#66593F",
    art: `<rect x="10" y="10" width="${width - 20}" height="${height - 20}" fill="none" stroke="${accent}" stroke-width="3"/>
      <rect x="16" y="16" width="${width - 32}" height="${height - 32}" fill="none" stroke="${mix(accent, 55, "#FBF6EC")}" stroke-width="1"/>
      ${[[16, 16, 0], [width - 16, 16, 90]].map(([x, y, turn]) => `<g transform="translate(${x} ${y}) rotate(${turn})" fill="none" stroke="${accent}">
        <path d="M0 54C30 54 54 30 54 0" stroke-width="1.6"/><path d="M0 42C23 42 42 23 42 0"/><path d="M0 68C18 66 26 60 30 48C42 52 50 44 48 30C60 26 66 18 68 0" stroke-width=".9"/><circle cx="15" cy="15" r="5" fill="${accent}"/></g>`).join("")}
      <path d="M16 ${height - 38}A22 22 0 0 1 38 ${height - 16}M${width - 16} ${height - 38}A22 22 0 0 0 ${width - 38} ${height - 16}" fill="none" stroke="${accent}" stroke-width="1.6"/>
      <g fill="${accent}" transform="translate(${width / 2} 66)"><path d="M0-6 6 0 0 6-6 0Z"/><path d="M-92-.6H-14V.6H-92ZM14-.6H92V.6H14Z" opacity=".6"/></g>`,
  }),
  midnight: ({ accent }) => ({
    paper: "#121216", ink: "#FAF6F0", muted: "#C2BDB4", footer: "#FAF6F0",
    art: `${Array.from({ length: 13 }, (_, row) => Array.from({ length: 13 }, (_, column) => {
      const reach = column + (12 - row);
      if (reach < 13 || (row * 7 + column * 5 + row * column) % 3 === 0) return "";
      return `<rect x="${width - 13 * 17 + column * 17}" y="${row * 17 + 12}" width="13" height="13" rx="3" fill="${accent}" opacity="${((reach - 12) / 12 * 0.34).toFixed(2)}"/>`;
    }).join("")).join("")}
      <rect width="${width}" height="12" fill="${accent}"/>
      <rect x="24" y="32" width="${width - 48}" height="418" rx="10" fill="none" stroke="#FAF6F0" stroke-opacity=".18"/>
      <rect y="470" width="${width}" height="${height - 470}" fill="#FAF6F0"/><rect y="466" width="${width}" height="4" fill="${accent}"/>`,
  }),
  swiss: ({ accent }) => ({
    paper: "#FFFFFF", ink: "#121216", muted: "#55555E", left: true,
    art: `<rect width="16" height="${height}" fill="${accent}"/>
      <g transform="translate(706 0)"><rect width="136" height="136" fill="${accent}"/><circle cx="68" cy="68" r="68" fill="${mix(accent, 14)}"/>
      <rect y="136" width="136" height="136" fill="${mix(accent, 14)}"/><path d="M0 272A136 136 0 0 1 136 136V272Z" fill="${accent}"/>
      <rect y="272" width="136" height="136" fill="#121216"/><path d="M0 272H136A136 136 0 0 1 0 408Z" fill="${mix(accent, 40)}"/></g>`,
  }),
  verdant: ({ accent }) => ({
    paper: mix(accent, 6), ink: mix(accent, 45, "#0d1512"), muted: mix(accent, 45, "#33403a"),
    art: `<path d="M0 0H300C250 70 160 60 120 120S60 220 0 230Z" fill="${mix(accent, 14)}"/><path d="M0 0H200C165 48 110 45 80 88S38 150 0 156Z" fill="${mix(accent, 26)}"/>
      <path d="M${width} 0H590C640 50 720 40 750 100S800 180 ${width} 190Z" fill="${mix(accent, 11)}"/>
      <path d="M0 ${height}V505C120 470 220 560 380 545S640 480 ${width} 520V${height}Z" fill="${mix(accent, 12)}"/>
      <rect x="13" y="13" width="${width - 26}" height="${height - 26}" rx="22" fill="none" stroke="${mix(accent, 45)}" stroke-width="1.2"/>`,
  }),
  royal: ({ accent }) => ({
    paper: mix(accent, 5), ink: mix(accent, 45, "#0c0818"), muted: mix(accent, 40, "#3a3448"),
    art: `${rosette(width / 2, 292, 275, 12, mix(accent, 11))}
      <rect x="9" y="9" width="${width - 18}" height="${height - 18}" fill="none" stroke="${accent}" stroke-width="6"/>
      <rect x="17" y="17" width="${width - 34}" height="${height - 34}" fill="none" stroke="${mix(accent, 50)}" stroke-width="1.2"/>
      ${corners(`<rect x="6" y="6" width="38" height="38" fill="${accent}"/><path d="M25 13 37 25 25 37 13 25Z" fill="none" stroke="${mix(accent, 25)}" stroke-width="1.6"/><circle cx="25" cy="25" r="3.5" fill="${mix(accent, 25)}"/>`)}`,
  }),
};

/** Heading and text fonts for each Indian script. The Noto Serif weights match the Cormorant headings. */
const scripts = {
  hi: ["Tiro Devanagari Hindi", "Noto Sans Devanagari"], mr: ["Tiro Devanagari Hindi", "Noto Sans Devanagari"],
  ta: ["Noto Serif Tamil", "Noto Sans Tamil"], te: ["Noto Serif Telugu", "Noto Sans Telugu"],
  kn: ["Noto Serif Kannada", "Noto Sans Kannada"], ml: ["Noto Serif Malayalam", "Noto Sans Malayalam"],
  bn: ["Noto Serif Bengali", "Noto Sans Bengali"], bho: ["Tiro Devanagari Hindi", "Noto Sans Devanagari"],
};

function page(design) {
  const { paper, ink, muted, art, left, footer } = families[design.family](design);
  const icon = renderToStaticMarkup(createElement(icons[design.icon], { size: 26, strokeWidth: 1.7, color: design.accent }));
  const [serif, sans] = scripts[design.lang] ?? [];
  const heading = left
    ? `600 ${sans ? 44 : 42}px ${sans ? `'${sans}'` : "'Clash Display'"}`
    : `600 ${sans ? 46 : 52}px ${sans ? `'${serif}'` : "'Cormorant Garamond'"}`;
  const text = sans ? `400 16px '${sans}'` : "500 15px Satoshi";
  const x = left ? "left:72px;text-align:left" : "left:0;width:100%;text-align:center";
  const medalTop = 489;
  return `<!doctype html><html lang="${design.lang}"><head><meta charset="utf-8">
    <link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=clash-display@600&display=block">
    <link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=satoshi@500&display=block">
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600&family=Tiro+Devanagari+Hindi&family=Noto+Sans+Devanagari:wght@400;600${["Bengali", "Kannada", "Malayalam", "Tamil", "Telugu"].map((script) => `&family=Noto+Serif+${script}:wght@600&family=Noto+Sans+${script}:wght@400;600`).join("")}&display=block">
    <style>body{margin:0;width:${width}px;height:${height}px;position:relative;overflow:hidden;background:${paper}}
    svg.art{position:absolute;inset:0}p,h1{position:absolute;margin:0;white-space:nowrap}
    h1{font:${heading};color:${ink};${x};top:${left ? 98 : sans ? 90 : 95}px;line-height:1.35;font-synthesis:none}
    p{font:${text};color:${muted};${x};line-height:1.4}</style></head><body>
    <svg class="art" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${art}</svg>
    <h1><span>${design.title}</span></h1><p style="top:184px">${design.intro}</p>
    <div style="position:absolute;top:351px;height:3px;width:64px;border-radius:2px;background:${design.accent};left:${left ? 72 : width / 2 - 32}px"></div>
    <p style="top:365px">${design.line}</p>
    <div style="position:absolute;left:${left ? 72 : 58}px;top:${medalTop}px;width:64px;height:64px;border:2px solid ${footer ? "#121216" : design.accent};border-radius:50%;display:grid;place-items:center;background:${footer ? "#121216" : left ? "#fff" : paper}">${icon}</div>
    </body></html>`;
}

await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const tab = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
for (const design of designs) {
  const file = new URL(`${design.id}.png`, output);
  if (!redraw && await access(file).then(() => true, () => false)) continue;
  await tab.setContent(page(design), { waitUntil: "load" });
  const missing = await tab.evaluate(async () => {
    await document.fonts.ready;
    const limit = document.querySelector("h1").offsetLeft ? 590 : 692;
    const title = document.querySelector("h1 span");
    const box = title.getBoundingClientRect().width;
    if (box > limit) document.querySelector("h1").style.fontSize = `${parseFloat(getComputedStyle(title).fontSize) * limit / box}px`;
    return [...document.querySelectorAll("h1, p")].filter((node) => {
      const style = getComputedStyle(node);
      return !document.fonts.check(`${style.fontWeight} 20px ${style.fontFamily}`, node.textContent);
    }).map((node) => node.textContent);
  });
  if (missing.length) throw new Error(`${design.id}: font did not load for ${missing.join(", ")}`);
  await tab.screenshot({ path: file.pathname });
  console.log(design.id);
}
process.exit(0); // Closing Chrome can wait forever on a font connection.
