// Draws finished samples of the ready-made designs, name and QR code included, into public/samples.
// The public pages use them because the live preview needs a browser to draw it.
// Usage: node scripts/render-sample-certificates.mjs   (needs Google Chrome; --redraw replaces samples that exist)
import { access, mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { createServer } from "vite";

const output = new URL("../public/samples/", import.meta.url);
const verifyUrl = "https://qertiva.vercel.app/verify"; // This address must keep working: it is inside the pictures.

await mkdir(output, { recursive: true });
const server = await createServer({ server: { port: 5199, strictPort: true }, logLevel: "error" });
await server.listen();
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 842, height: 595 }, deviceScaleFactor: 1.425 });
await page.goto("http://127.0.0.1:5199/robots.txt");
await page.setContent(`<base href="http://127.0.0.1:5199/"><style>body{margin:0}</style><div id="sheet"></div>`);

await page.evaluate(() => import("/src/lib/certificate-fonts.css"));
const ids = await page.evaluate(async () => {
  const { certificateDesigns, unreviewedDesigns } = await import("/src/lib/certificate-designs.ts");
  return [...certificateDesigns, ...unreviewedDesigns].map(({ id }) => id).filter((id) => id !== "birth");
});
const redraw = process.argv.includes("--redraw");
let drawn = 0;
for (const id of ids) {
  const file = new URL(`${id}.jpg`, output).pathname;
  if (!redraw && await access(file).then(() => true, () => false)) continue;
  await page.evaluate(async ({ id, verifyUrl }) => {
    const [designs, renderer, text] = await Promise.all([
      import("/src/lib/certificate-designs.ts"), import("/src/lib/certificate-html-renderer.ts"), import("/src/lib/certificate-text.ts"),
    ]);
    const design = [...designs.certificateDesigns, ...designs.unreviewedDesigns].find((item) => item.id === id);
    await text.loadCertificateTextFonts([design.sampleName, ...Object.values(design.sampleData)].join(" "));
    const sheet = document.getElementById("sheet");
    renderer.renderCertificateInto(sheet, {
      template: designs.builtInIssuanceTemplate(design), fields: design.fields,
      recipientName: design.sampleName, recipientData: design.sampleData, orgName: "Example issuer",
      canvasWidth: 842, canvasHeight: 595, certificateId: "QRT-2026-SAMPLE", qrDataUrl: await renderer.buildQrDataUrl(verifyUrl),
    });
    await renderer.waitForImages(sheet);
    await document.fonts.ready;
  }, { id, verifyUrl });
  await page.screenshot({ path: file, type: "jpeg", quality: 84 });
  drawn++;
}
console.log(`${drawn} samples drawn, ${ids.length - drawn} kept`);
process.exit(0); // Closing Chrome can wait forever on a font connection.
