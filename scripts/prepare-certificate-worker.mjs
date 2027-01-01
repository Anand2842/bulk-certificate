import { copyFile, mkdir, mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const project = fileURLToPath(new URL("../", import.meta.url));
const designs = "public/designs";
const designTypes = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const designFiles = (await readdir(join(project, designs), { withFileTypes: true }))
  .filter((entry) => entry.isFile() && designTypes.has(extname(entry.name).toLowerCase()))
  .map(({ name }) => join(designs, name));

const files = [
  "package.json",
  "package-lock.json",
  "scripts/certificate-worker.mjs",
  "scripts/certificate-worker-browser.mjs",
  "src/lib/certificate-generator.ts",
  "src/lib/certificate-html-renderer.ts",
  "src/lib/certificate-layout.ts",
  "src/lib/certificate-page.ts",
  "src/lib/certificate-brand.ts",
  "src/lib/certificate-text.ts",
  "src/lib/certificate-helvetica-advances.ts",
  "src/lib/certificate-fonts.css",
  ...["bengali", "devanagari", "kannada", "malayalam", "tamil", "telugu"].map((script) => `src/assets/noto-sans-${script}.woff2`),
  ...designFiles,
];

const output = await mkdtemp(join(tmpdir(), "qertiva-certificate-worker-"));
for (const file of files) {
  const destination = join(output, file);
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(join(project, file), destination);
}
await copyFile(join(project, "deploy/certificate-worker/Dockerfile"), join(output, "Dockerfile"));
await writeFile(join(output, ".dockerignore"), ".env*\nnode_modules\n.git\n*.log\n");
console.log(output);
