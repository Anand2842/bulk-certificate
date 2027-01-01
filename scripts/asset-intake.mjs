// Files new artwork: one row in intake.csv for every picture in a folder. See docs/asset-intake.md.
// node scripts/asset-intake.mjs [folder]   Nothing is uploaded or published, and no picture is changed.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import Papa from "papaparse";
import { occasions, purposes } from "../src/lib/design-search.ts";

const folder = process.argv[2] ?? "output/asset-intake";
const sheet = join(folder, "intake.csv");
const any = ["any"];
const kinds = ["background", "element"];
/** Typed by whoever catalogues the picture. A list means only these words; several go in one cell with ; between them. */
const typed = {
  kind: kinds,
  occasion: [...Object.keys(occasions), ...any],
  purpose: [...Object.keys(purposes), ...any],
  audience: ["coaching", "it", "beauty", "healthcare", "skills", "events", "corporate", "college", "school", "ngo", ...any],
  style: ["formal", "minimalist", "contemporary", "botanical", "geometric", "celebratory", "heritage"],
  colour_family: ["blue", "green", "red", "maroon", "violet", "gold", "orange", "black", "white", "cream"],
  language_ready: ["en", "hi", "mr", "bn", "bho", "ta", "te", "kn", "ml", ...any],
  format: ["a4-landscape", "a4-portrait", "letter-landscape", "letter-portrait", "element"],
  access: ["standard", "premium"],
  sibling_of: null,
  tool: null, model: null, made_on: null, prompt: null, rights: null, reviewer: null,
  no_lettering: ["yes", "no"], no_qr_pattern: ["yes", "no"], no_official_seal: ["yes", "no"],
};
const single = ["kind", "format", "access", "no_lettering", "no_qr_pattern", "no_official_seal"];
const columns = ["intake_id", "file", "status", "problems", ...Object.keys(typed), "pixel_width", "pixel_height", "bytes", "transparent", "print_compatible", "digital_only"];

/** The real size, read from the file itself: a name or a resolution tag can be wrong. */
function measure(path) {
  const data = readFileSync(path);
  const size = (width, height, transparent) => ({ pixel_width: width, pixel_height: height, bytes: data.length, transparent: transparent ? "yes" : "no" });
  if (data.length > 33 && data.readUInt32BE(0) === 0x89504e47) return size(data.readUInt32BE(16), data.readUInt32BE(20), [4, 6].includes(data[25]) || data.includes("tRNS"));
  if (data.length > 4 && data.readUInt16BE(0) === 0xffd8) {
    for (let at = 2; at + 9 < data.length; at += 2 + data.readUInt16BE(at + 2)) {
      if (data[at + 1] >= 0xc0 && data[at + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(data[at + 1])) return size(data.readUInt16BE(at + 7), data.readUInt16BE(at + 5), false);
    }
  }
  return null;
}

/** A4 at 300 pixels an inch: 3579 × 2552 with bleed, 3508 × 2481 without. */
function printUse({ kind, pixel_width, pixel_height }) {
  const [long, short] = [Math.max(pixel_width, pixel_height), Math.min(pixel_width, pixel_height)];
  if (kind === "element") return { print_compatible: `up to ${Math.floor(long / 300 * 25.4)} mm wide or tall`, digital_only: "no" };
  if (long >= 3579 && short >= 2552) return { print_compatible: "yes", digital_only: "no" };
  return { print_compatible: long >= 3508 && short >= 2481 ? "no bleed" : "no", digital_only: "yes" };
}

function review(row, ids) {
  const problems = [];
  for (const [column, allowed] of Object.entries(typed)) {
    const words = String(row[column] ?? "").split(";").map((word) => word.trim()).filter(Boolean);
    if (!words.length) { if (column !== "sibling_of") problems.push(`fill in ${column}`); continue; }
    const wrong = allowed ? words.filter((word) => !allowed.includes(word.toLowerCase())) : [];
    if (wrong.length) problems.push(`${column}: "${wrong.join(", ")}" is not in the list`);
    else if (allowed) row[column] = words.map((word) => word.toLowerCase()).join("; ");
    if (single.includes(column) && words.length > 1) problems.push(`${column}: choose one`);
  }
  if (row.sibling_of && (row.sibling_of === row.intake_id || !ids.has(row.sibling_of))) problems.push(`sibling_of: no other asset is called ${row.sibling_of}`);
  if (row.kind && (row.kind === "element") !== (row.format === "element")) problems.push("format: use element for elements, and a page format for backgrounds");
  if (row.kind === "background" && /^(a4|letter)-/.test(row.format) && (row.pixel_width > row.pixel_height) !== row.format.endsWith("landscape")) problems.push("format: the picture is turned the other way");
  if (row.kind === "element" && row.transparent === "no") problems.push("an element needs a transparent background");
  return problems;
}

mkdirSync(folder, { recursive: true });
const saved = existsSync(sheet) ? Papa.parse(readFileSync(sheet, "utf8").replace(/^\ufeff/, ""), { header: true, skipEmptyLines: true }) : { data: [], meta: { fields: [] } };
const rows = saved.data;
const known = new Set(rows.map(({ file }) => file));
let last = Math.max(0, ...rows.map(({ intake_id }) => Number(/^QA-(\d+)$/.exec(intake_id)?.[1] ?? 0)));
const pictures = readdirSync(folder, { recursive: true }).map(String).filter((file) => [".png", ".jpg", ".jpeg", ".webp"].includes(extname(file).toLowerCase())).sort();
for (const file of pictures) if (!known.has(file)) rows.push({ file });
for (const row of rows) row.intake_id ||= `QA-${String(last += 1).padStart(4, "0")}`;
const ids = new Set(rows.map(({ intake_id }) => intake_id));

for (const row of rows) {
  const path = join(folder, row.file);
  const size = existsSync(path) && statSync(path).isFile() ? measure(path) : null;
  const problems = size ? [] : [existsSync(path) ? "not a PNG or JPEG picture" : "the file is missing"];
  if (size) Object.assign(row, size);
  problems.push(...review(row, ids));
  Object.assign(row, size ? printUse(row) : { print_compatible: "", digital_only: "" });
  const failed = ["no_lettering", "no_qr_pattern", "no_official_seal"].filter((column) => row[column] === "no");
  if (failed.length) problems.unshift(`failed the checklist: ${failed.join(", ")}`);
  row.status = failed.length ? "rejected" : problems.length ? "needs work" : "accepted";
  row.problems = problems.join(". ");
}

const extra = saved.meta.fields.filter((field) => !columns.includes(field)); // a column someone added is kept
writeFileSync(sheet, `\ufeff${Papa.unparse(rows, { columns: [...columns, ...extra], newline: "\n" })}\n`);
const count = (status) => rows.filter((row) => row.status === status).length;
console.log(`${rows.length} assets in ${sheet}: ${count("accepted")} accepted, ${count("needs work")} need work, ${count("rejected")} rejected. ${rows.filter(({ digital_only }) => digital_only === "yes").length} are digital only.`);
