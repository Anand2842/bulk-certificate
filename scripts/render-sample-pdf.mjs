// Draws the public sample certificate (src/lib/sample-certificate.ts) as a print-ready PDF: public/samples/qertiva-sample-certificate.pdf
// A4 landscape with 3 mm bleed. Everything is a shape or an embedded font in CMYK, so it is sharp at any size. The QR code is pure black.
// Usage: node scripts/render-sample-pdf.mjs   Run it again when the site's address changes: the address is inside the QR code.
import { readFile, writeFile } from "node:fs/promises";
import fontkit from "@pdf-lib/fontkit";
import { cmyk, PDFDocument } from "pdf-lib";
import QRCode from "qrcode";
import { sampleCertificate as sample, samplePath } from "../src/lib/sample-certificate.ts";

const root = new URL("../", import.meta.url);
const site = "https://qertiva.vercel.app"; // This address must keep working: it is printed.
const mm = 72 / 25.4, bleed = 3, trim = { width: 297, height: 210 };

/** The space kept for each part, in mm from the top left of the finished sheet. Nothing else may enter it. */
const areas = {
  notice: { x: 78, y: 12, width: 141, height: 11 },
  heading: { x: 50, y: 24, width: 197, height: 38 }, // two lines of a long title
  intro: { x: 98, y: 64, width: 101, height: 8 },
  name: { x: 45, y: 78, width: 207, height: 34 }, // two lines of a long name
  rule: { x: 137, y: 117, width: 23, height: 3 },
  completed: { x: 98, y: 125, width: 101, height: 8 },
  course: { x: 45, y: 134, width: 207, height: 16 },
  date: { x: 98, y: 151, width: 101, height: 8 },
  mark: { x: 20, y: 166, width: 28, height: 28 },
  signatoryLeft: { x: 55, y: 166, width: 33, height: 28 }, // a signature above the line, a name and a post below it
  signatoryRight: { x: 209, y: 166, width: 33, height: 28 },
  issuer: { x: 90, y: 173, width: 117, height: 8 },
  code: { x: 90, y: 182, width: 117, height: 8 },
  qr: { x: 246, y: 161, width: 34, height: 34 }, // 4 blank modules on every side are part of this square
  caption: { x: 246, y: 195.5, width: 34, height: 5 },
};
const boxes = Object.entries(areas);
for (const [index, [name, a]] of boxes.entries()) {
  if (a.x < 10 || a.y < 10 || a.x + a.width > trim.width - 10 || a.y + a.height > trim.height - 9) throw new Error(`${name} is too close to the edge`);
  for (const [other, b] of boxes.slice(index + 1)) {
    if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) throw new Error(`${name} and ${other} overlap`);
  }
}

const red = cmyk(0, 1, 0.8, 0.05), paper = cmyk(0, 0.01, 0.05, 0.02), black = cmyk(0, 0, 0, 1), grey = cmyk(0, 0, 0, 0.7), white = cmyk(0, 0, 0, 0);
const pdf = await PDFDocument.create();
pdf.registerFontkit(fontkit);
pdf.setTitle(`Sample certificate ${sample.code}`);
pdf.setAuthor("Qertiva");
pdf.setSubject("A made-up sample. Nobody earned this certificate.");
const font = await pdf.embedFont(await readFile(new URL("public/fonts/noto-sans-print.ttf", root)), { subset: true });
const page = pdf.addPage([(trim.width + 2 * bleed) * mm, (trim.height + 2 * bleed) * mm]);
page.setBleedBox(0, 0, page.getWidth(), page.getHeight());
page.setTrimBox(bleed * mm, bleed * mm, trim.width * mm, trim.height * mm);
const X = (x) => (x + bleed) * mm, Y = (y) => (trim.height + bleed - y) * mm;
const block = (x, y, width, height, color) => page.drawRectangle({ x: X(x), y: Y(y + height), width: width * mm, height: height * mm, color });

function text(area, value, size, color = black) {
  const { x, y, width, height } = areas[area];
  const drawn = font.widthOfTextAtSize(value, size);
  if (drawn > width * mm) throw new Error(`${area} does not fit`);
  page.drawText(value, { x: X(x + width / 2) - drawn / 2, y: Y(y + height / 2) - size * 0.35, size, font, color });
}

block(-bleed, -bleed, trim.width + 2 * bleed, trim.height + 2 * bleed, paper);
block(-bleed, -bleed, trim.width + 2 * bleed, 4.2 + bleed, red);
page.drawRectangle({ x: X(7), y: Y(203), width: 283 * mm, height: 194 * mm, borderColor: red, borderWidth: 0.6, borderOpacity: 1 });
text("notice", "SAMPLE · NOT A REAL AWARD", 20, red);

const svg = await readFile(new URL("scripts/sample-heading.svg", root), "utf8");
const [, headingWidth] = svg.match(/viewBox="0 -1000 (\d+)/), { heading, mark, qr } = areas;
const scale = 178 * mm / Number(headingWidth);
page.drawSvgPath(svg.match(/ d="([^"]+)"/)[1], { x: X(heading.x + heading.width / 2) - Number(headingWidth) * scale / 2, y: Y(heading.y + 25), scale, color: black });

text("intro", "This is to certify that", 14, grey);
text("name", sample.recipientName, 42);
block(areas.rule.x, areas.rule.y + 1, areas.rule.width, 1, red);
text("completed", "has successfully completed", 14, grey);
text("course", sample.recipientData.course, 23);
text("date", sample.recipientData.date, 14, grey);
text("issuer", sample.issuer, 12);
text("code", `Certificate ID: ${sample.code}`, 11);
for (const area of ["signatoryLeft", "signatoryRight"]) {
  const { x, y, width } = areas[area];
  block(x, y + 15, width, 0.25, grey);
  const label = "Signatory (sample)";
  page.drawText(label, { x: X(x + width / 2) - font.widthOfTextAtSize(label, 8) / 2, y: Y(y + 20), size: 8, font, color: grey });
}

const middle = { x: X(mark.x + mark.width / 2), y: Y(mark.y + mark.height / 2) };
page.drawCircle({ ...middle, size: 12 * mm, borderColor: red, borderWidth: 1.6 });
page.drawCircle({ ...middle, size: 9.6 * mm, borderColor: red, borderWidth: 0.6, borderDashArray: [2, 2] });
page.drawCircle({ x: middle.x - 1.2, y: middle.y + 1.2, size: 9.5, borderColor: black, borderWidth: 4.8 });
page.drawLine({ start: { x: middle.x + 4.5, y: middle.y - 4.5 }, end: { x: middle.x + 10, y: middle.y - 10 }, color: red, thickness: 4.8, lineCap: 1 });

const { modules } = QRCode.create(site + samplePath, { errorCorrectionLevel: "M" });
const cell = qr.width / (modules.size + 8);
if (cell < 0.5) throw new Error("the QR squares are too small to print");
block(qr.x, qr.y, qr.width, qr.height, white);
// One shape for the whole code, so no hairlines show between the squares.
let path = "";
for (let row = 0; row < modules.size; row += 1) {
  for (let column = 0; column < modules.size; column += 1) {
    if (!modules.get(row, column)) continue;
    const start = column;
    while (column + 1 < modules.size && modules.get(row, column + 1)) column += 1;
    path += `M${start + 4} ${row + 4}H${column + 5}V${row + 5}H${start + 4}Z`;
  }
}
page.drawSvgPath(path, { x: X(qr.x), y: Y(qr.y), scale: cell * mm, color: black });
text("caption", "Scan to compare", 8);

const file = new URL("public/samples/qertiva-sample-certificate.pdf", root);
await writeFile(file, await pdf.save());
console.log(`Drawn: ${modules.size} × ${modules.size} code, ${cell.toFixed(2)} mm squares, ${(cell * 4).toFixed(1)} mm blank on each side. Opens ${site + samplePath}`);
