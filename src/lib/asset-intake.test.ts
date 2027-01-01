// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Papa from "papaparse";
import { expect, it } from "vitest";

/** The start of a PNG: enough to say how big it is and whether it has transparency. */
function png(width: number, height: number, colours = 2) {
  const data = Buffer.alloc(64);
  data.writeUInt32BE(0x89504e47, 0);
  data.writeUInt32BE(width, 16);
  data.writeUInt32BE(height, 20);
  data[24] = 8;
  data[25] = colours;
  return data;
}

const folder = mkdtempSync(join(tmpdir(), "intake-"));
const sheet = join(folder, "intake.csv");
const read = () => Papa.parse<Record<string, string>>(readFileSync(sheet, "utf8").replace(/^\ufeff/, ""), { header: true, skipEmptyLines: true }).data;
const run = () => execFileSync("node", ["scripts/asset-intake.mjs", folder], { stdio: ["ignore", "pipe", "ignore"] }).toString();
const filled = {
  kind: "background", occasion: "fdp; Seminar", purpose: "participation", audience: "college", style: "formal", colour_family: "blue; gold", language_ready: "any",
  format: "a4-landscape", access: "standard", tool: "GPT Images", model: "as shown", made_on: "2027-01-02", prompt: "Blank navy frame, \"quiet\" centre,\nno text", rights: "Own generation", reviewer: "Motu",
  no_lettering: "yes", no_qr_pattern: "yes", no_official_seal: "yes", my_note: "kept",
};

it("files artwork: measures it, keeps every field, and says what is wrong", () => {
  const files: [string, Buffer, Record<string, string>][] = [
    ["a-master.png", png(3579, 2552), {}],
    ["b-one-pixel-short.png", png(3578, 2552), { access: "premium", sibling_of: "QA-0001" }],
    ["c-small.png", png(1536, 1024), {}],
    ["d-element.png", png(1200, 1200, 6), { kind: "element", format: "element" }],
    ["e-solid-element.png", png(1200, 1200), { kind: "element", format: "element" }],
    ["f-pretend-writing.png", png(3579, 2552), { no_lettering: "no" }],
    ["g-wrong-word.png", png(3579, 2552), { occasion: "wedding", sibling_of: "QA-0999" }],
    ["h-portrait.png", png(2552, 3579), { format: "a4-portrait" }],
    ["i-turned.png", png(2552, 3579), {}],
    ["j-not-a-picture.png", Buffer.from("hello"), {}],
  ];
  for (const [file, data] of files) writeFileSync(join(folder, file), data);
  expect(run()).toContain("10 assets");
  expect(read().every(({ status }) => status === "needs work")).toBe(true);
  writeFileSync(sheet, Papa.unparse(read().map((row, index) => ({ ...row, ...filled, ...files[index][2] }))));
  expect(run()).toContain("5 accepted, 4 need work, 1 rejected");

  const rows = read();
  expect(rows[0]).toMatchObject({ ...filled, occasion: "fdp; seminar", intake_id: "QA-0001", status: "accepted", pixel_width: "3579", pixel_height: "2552", bytes: "64", print_compatible: "yes", digital_only: "no" });
  expect(rows.map(({ digital_only }) => digital_only)).toEqual(["no", "yes", "yes", "no", "no", "no", "no", "no", "no", ""]);
  expect(rows[1]).toMatchObject({ print_compatible: "no bleed", sibling_of: "QA-0001", status: "accepted" });
  expect(rows[4].problems).toContain("transparent");
  expect(rows[5]).toMatchObject({ status: "rejected", problems: "failed the checklist: no_lettering" });
  expect(rows[6].problems).toContain("wedding");
  expect(rows[6].problems).toContain("QA-0999");
  expect(rows[8].problems).toContain("turned the other way");

  const before = readFileSync(sheet, "utf8");
  run();
  expect(readFileSync(sheet, "utf8")).toBe(before); // running it again changes nothing
  writeFileSync(join(folder, "0-new.png"), png(3579, 2552));
  run();
  expect(read().at(-1)).toMatchObject({ file: "0-new.png", intake_id: "QA-0011", status: "needs work" });
});

it("explains every word the script accepts", async () => {
  const { occasions, purposes } = await import("./design-search");
  const guide = readFileSync("docs/asset-intake.md", "utf8");
  for (const word of [...Object.keys(occasions), ...Object.keys(purposes)]) expect(guide).toContain(`\`${word}\``);
});
