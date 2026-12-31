// Runs before "vite" and "vite build". The Fontshare licence lets us serve Satoshi and Clash Display from our own site,
// but not pass the files on through a public repository. So Git ignores them and each build downloads the official ones.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const fonts = {
  "satoshi-variable.woff2": [
    "https://cdn.fontshare.com/wf/NWBQYJIM7GCZ5XWD7D26ARB3VDY55ZRT/K63EV2KZIGKLE7RANQ2U42S6SVHU5RJ7/X6XYTKIVDUW7GZTZPZNN4EUM5KH54KHF.woff2",
    "e739aff9b4d02c264341d6d4872edcda28e79373aeda936f659566a1cd3eb47f",
  ],
  "clash-display-variable.woff2": [
    "https://cdn.fontshare.com/wf/DK2FOA46SRWJ5HXWWU5TK4N4CMHYD236/FPEAXZZSH5L2K5MTJFRIWD2MC32IJMN3/THOOS4VOCKT7H2XEB27NQDYM2NYS4AAR.woff2",
    "e0ec5644c93b04de82f06a076beabfd0e3688ff89655affecf17c92e2747a45d",
  ],
};
const matches = (bytes, hash) => createHash("sha256").update(bytes).digest("hex") === hash;

for (const [name, [url, hash]] of Object.entries(fonts)) {
  const file = new URL(`../public/fonts/${name}`, import.meta.url);
  const saved = await readFile(file).catch(() => null);
  if (saved && matches(saved, hash)) continue;
  const response = await fetch(url);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!response.ok || !matches(bytes, hash)) throw new Error(`Could not download ${name} from Fontshare (${response.status}).`);
  await writeFile(file, bytes);
}
