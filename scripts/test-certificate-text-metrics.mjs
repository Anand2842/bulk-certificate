// Run with node scripts/test-certificate-text-metrics.mjs.
// Set CERTIFICATE_TEST_BROWSER_CHANNEL to use an installed Chromium browser.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { PDFDocument, PDFArray, PDFRawStream, StandardFontEmbedder, decodePDFRawStream } from "pdf-lib";
import { createServer } from "vite";
import { createCertificateWorkerRenderer } from "./certificate-worker-browser.mjs";

const origin = "http://127.0.0.1:4179";
const root = fileURLToPath(new URL("../", import.meta.url));
const channel = process.env.CERTIFICATE_TEST_BROWSER_CHANNEL;
process.env.VITE_SUPABASE_URL = origin;
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "local-fixture-only";

const organization = { id: "11111111-1111-4111-8111-111111111111", name: "Fixture issuer" };
const user = { id: "22222222-2222-4222-8222-222222222222", aud: "authenticated", role: "authenticated" };
const templateId = "33333333-3333-4333-8333-333333333333";
const names = {
  latin: "Alexandria Christiana Montgomery-Washington Alessandra Victoria Kensington Álvarez",
  shaped: "",
};
/** One script for each page size and direction, so every bundled font is measured. */
const shapedNames = [
  "कुमारी प्रज्ञाश्री वसुधा चन्द्रप्रभा राजराजेश्वरी सूर्यप्रतापसिंह चित्रलेखा जयप्रकाश",
  "ஸ்ரீ வெங்கடேஸ்வரன் கிருஷ்ணமூர்த்தி லக்ஷ்மிநாராயணன் மீனாக்ஷி சுந்தரேஸ்வரன்",
  "శ్రీ వేంకటేశ్వర్లు లక్ష్మీనారాయణ కృష్ణమూర్తి సత్యనారాయణ స్వామి ప్రసన్నాంజనేయులు",
  "ಶ್ರೀ ವೆಂಕಟೇಶ್ವರ ಲಕ್ಷ್ಮೀನಾರಾಯಣ ಕೃಷ್ಣಮೂರ್ತಿ ಸತ್ಯನಾರಾಯಣ ಸ್ವಾಮಿ ಪ್ರಸನ್ನಾಂಜನೇಯ",
  "ശ്രീ വെങ്കടേശ്വരൻ ലക്ഷ്മീനാരായണൻ കൃഷ്ണമൂർത്തി സത്യനാരായണൻ പ്രസന്നാഞ്ജനേയൻ",
];
const portraitSizes = { A4: [595, 842], A5: [420, 595], Letter: [612, 792], custom: [640, 810] };
const orientations = ["portrait", "landscape"];

const server = await createServer({ root, server: { host: "127.0.0.1", port: 4179, strictPort: true } });
const worker = await createCertificateWorkerRenderer({ channel });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel });
  const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1250, height: 900 } });
  await context.addInitScript((fixtureUser) => {
    if (location.hostname !== "127.0.0.1") return;
    localStorage.setItem("sb-127-auth-token", JSON.stringify({
      access_token: "local-fixture-only",
      refresh_token: "local-fixture-only",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: fixtureUser,
    }));
  }, user);

  let template;
  let tested = 0;
  let fields;
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const resource = url.pathname.split("/").at(-1);
    if (url.pathname === "/auth/v1/user") return route.fulfill({ json: user });
    if (!url.pathname.startsWith("/rest/v1/")) return route.continue();
    if (url.pathname.includes("/rpc/")) return route.fulfill({ json: null }); // usage and notices do not affect the text
    const fixtures = { organizations: organization, templates: template, template_fields: fields };
    assert.ok(Object.prototype.hasOwnProperty.call(fixtures, resource), `Unexpected fixture request: ${resource}`);
    return route.fulfill({ json: fixtures[resource] });
  });

  const page = await context.newPage();
  const pdfPage = await worker.open({ signal: AbortSignal.timeout(120_000) });
  try {
    for (const [format, size] of Object.entries(portraitSizes)) {
      for (const orientation of orientations) {
        const portrait = orientation === "portrait";
        names.shaped = shapedNames[tested++ % shapedNames.length];
        const [width, height] = portrait ? size : [...size].reverse();
        const maxWidth = Math.round(width * 0.53);
        const definitions = [
          {
            fieldKey: "latin", label: names.latin, xPosition: portrait ? 14 : 50, yPosition: 27, fontSize: 42,
            fontColor: "#141e32", fontWeight: "bold", textAlign: portrait ? "left" : "center",
            verticalAlign: portrait ? "top" : "middle", maxWidth, fitMode: "shrink_wrap", maxLines: 2, minFontSize: 8,
          },
          {
            fieldKey: "shaped", label: names.shaped, xPosition: portrait ? 86 : 50, yPosition: 66, fontSize: 42,
            fontColor: "#141e32", fontWeight: portrait ? "normal" : "bold", textAlign: portrait ? "right" : "center",
            verticalAlign: portrait ? "baseline" : "bottom", maxWidth, fitMode: "shrink_wrap", maxLines: 2, minFontSize: 8,
          },
        ];
        template = {
          id: templateId, organization_id: organization.id, name: `${format} ${orientation}`,
          width_px: width, height_px: height, show_qr_code: false, show_certificate_id: false, show_org_name: false,
        };
        fields = definitions.map((field) => ({
          id: field.fieldKey, field_key: field.fieldKey, label: field.label, x_position: field.xPosition, y_position: field.yPosition,
          font_size: field.fontSize, font_color: field.fontColor, font_weight: field.fontWeight, text_align: field.textAlign,
          vertical_align: field.verticalAlign, max_width: field.maxWidth, fit_mode: field.fitMode,
          max_lines: field.maxLines, min_font_size: field.minFontSize,
        }));
        await page.goto(`${origin}/templates/${templateId}/edit`);
        await page.waitForFunction((name) => document.querySelector('[aria-label="Template name"]')?.value === name, template.name);
        const editor = await readText(page, width, height);
        await page.getByRole("button", { name: "Preview", exact: true }).click();
        await page.getByRole("heading", { name: "Certificate preview", exact: true }).waitFor();
        const preview = await readText(page, width, height);
        compareEditorAndPreview(editor, preview, maxWidth);

        await pdfPage.prepare({
          width, height, fields: definitions, organizationName: organization.name, templateName: template.name,
          displayToggles: { showQrCode: false, showCertificateId: false, showOrgName: false },
        }, origin);
        const pdf = await pdfPage.render({
          recipientName: names.latin, recipientData: names, serialNumber: "CERT-FIXTURE", verificationToken: "fixture",
        });
        await comparePdf(pdf, preview, width, height);
        console.log(`Text metrics passed for ${template.name} · ${width}×${height}`);
      }
    }
  } finally {
    await pdfPage.close();
  }
} finally {
  await browser?.close();
  await worker.close();
  await server.close();
}

async function readText(page, width, height) {
  // Waits and measures in one step, because the text is drawn again when its font, QR code or width arrives.
  const measured = await page.waitForFunction(([width, height]) => {
    const blocks = [...document.querySelectorAll('section[aria-label="Certificate canvas"] svg:has(> text)')];
    if (blocks.length !== 2 || blocks.some((svg) => !svg.getBoundingClientRect().width)) return false;
    const metrics = document.createElement("canvas").getContext("2d");
    const measured = blocks.map((svg) => {
      let canvas = svg.parentElement;
      while (canvas && (canvas.style.width !== width + "px" || canvas.style.height !== height + "px")) {
        canvas = canvas.parentElement;
      }
      if (!canvas) throw new Error("Certificate canvas dimensions were not applied.");
      const canvasRect = canvas.getBoundingClientRect();
      const svgRect = svg.getBoundingClientRect();
      const zoom = canvasRect.width / width;
      const style = getComputedStyle(svg);
      metrics.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      return Array.from(svg.children, (line) => {
        const text = line.textContent;
        const ink = metrics.measureText(text);
        return {
          text,
          ready: document.fonts.check(metrics.font, text),
          natural: ink.width,
          fontSize: parseFloat(style.fontSize),
          x: (svgRect.left - canvasRect.left) / zoom + Number(line.getAttribute("x")),
          baseline: (svgRect.top - canvasRect.top) / zoom + Number(line.getAttribute("y")),
          advance: Number(line.getAttribute("textLength")),
          ink: { left: ink.actualBoundingBoxLeft, right: ink.actualBoundingBoxRight,
            ascent: ink.actualBoundingBoxAscent, descent: ink.actualBoundingBoxDescent },
        };
      });
    });
    const settled = measured[1].every(({ ready, natural, advance }) => ready && Math.abs(natural - advance) < 0.05);
    return settled && measured;
  }, [width, height]);
  return measured.jsonValue();
}

function within(actual, expected, tolerance) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected} by more than ${tolerance}`);
}

function compareEditorAndPreview(editor, preview, maxWidth) {
  assert.equal(editor.length, 2);
  assert.equal(preview.length, 2);
  for (const [index, lines] of preview.entries()) {
    assert.equal(lines.length, 2);
    assert.deepEqual(lines.map(({ text }) => text), editor[index].map(({ text }) => text));
    const expectedName = Object.values(names)[index];
    assert.equal(lines.map(({ text }) => text).join(" ").replaceAll(" ", ""), expectedName.replaceAll(" ", ""));
    for (const [lineIndex, line] of lines.entries()) {
      const source = editor[index][lineIndex];
      assert.equal(line.fontSize, source.fontSize);
      // Chrome sometimes measures a long Kannada word about 0.5 px wider in the editor. The preview and PDF always agree.
      const slack = index === 1 ? 1 : 0;
      within(line.advance, source.advance, slack);
      assert.ok(line.advance <= maxWidth && line.fontSize < 42);
      // DOM layout rounds transformed box coordinates.
      within(line.x, source.x, 0.05 + slack);
      within(line.baseline, source.baseline, 0.05);
    }
  }
}

async function comparePdf(bytes, preview, width, height) {
  const pdf = await PDFDocument.load(bytes);
  const page = pdf.getPage(0);
  assert.deepEqual(page.getSize(), { width, height });
  const contents = page.node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray() : [contents];
  const operators = streams.map((entry) => Buffer.from(decodePDFRawStream(pdf.context.lookup(entry, PDFRawStream)).decode()).toString()).join("\n");

  const [latin, shaped] = preview;
  const helveticaBold = StandardFontEmbedder.for("Helvetica-Bold");
  const vector = [...operators.matchAll(/\/Helvetica(?:-Bold)?-\d+ ([\d.]+) Tf\s+[\d.]+ TL\s+1 0 0 1 ([\d.]+) ([\d.]+) Tm\s+<([\da-f]+)> Tj/gi)];
  assert.equal(vector.length, latin.length);
  for (const [[, fontSize, x, y, encoded], line] of vector.map((entry, index) => [entry, latin[index]])) {
    assert.equal(Buffer.from(encoded, "hex").toString("latin1"), line.text);
    const advance = Array.from(line.text).reduce((width, character) => width + helveticaBold.widthOfTextAtSize(character, Number(fontSize)), 0);
    within(Number(fontSize), line.fontSize, 0.001);
    within(advance, line.advance, 0.0001);
    within(Number(x), line.x, 0.05);
    within(height - Number(y), line.baseline, 0.05);
  }
  const images = [...operators.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) cm\s+1 0 0 1 0 0 cm\s+([\d.]+) 0 0 ([\d.]+) 0 0 cm\s+1 0 0 1 0 0 cm\s+\/Image-\d+ Do/g)];
  assert.equal(images.length, shaped.length);
  for (const [[, x, y, imageWidth, imageHeight], line] of images.map((entry, index) => [entry, shaped[index]])) {
    const ink = line.ink;
    const baseline = height - line.baseline;
    // Raster layers round and pad ink bounds to whole points.
    within(Number(x), Math.floor(line.x - ink.left) - 1, 1);
    within(Number(y), Math.floor(baseline - ink.descent) - 1, 1);
    within(Number(x) + Number(imageWidth), Math.ceil(line.x + ink.right) + 1, 1);
    within(Number(y) + Number(imageHeight), Math.ceil(baseline + ink.ascent) + 1, 1);
  }
}
