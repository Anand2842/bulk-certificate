import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { build } from "vite";

const project = new URL("../", import.meta.url);
const origin = "http://127.0.0.1";
export const fontAssets = [
  ["/certificate-fonts.css", "src/lib/certificate-fonts.css", "text/css"],
  ...["bengali", "devanagari", "kannada", "malayalam", "tamil", "telugu"].map((script) =>
    [`/src/assets/noto-sans-${script}.woff2`, `src/assets/noto-sans-${script}.woff2`, "font/woff2"]),
];
const designTypes = new Map([
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webp", "image/webp"],
]);
const privateHost = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.|\[::1?\]|\[f[cd]|\[fe80)/i;
const publicAsset = (url) => url.protocol === "https:" && !privateHost.test(url.hostname);
const pageHtml = [
  "<!doctype html><meta charset=utf-8><title>Certificate renderer</title>",
  "<link rel=stylesheet href=/certificate-fonts.css><script src=/renderer.js></script>",
].join("");

export async function createCertificateWorkerRenderer({ channel, allowedOrigins = [] } = {}) {
  const designRoot = new URL("public/designs/", project);
  const [built, fontFiles, designFiles] = await Promise.all([
    build({
      configFile: false, publicDir: false, logLevel: "warn",
      build: {
        write: false, reportCompressedSize: false,
        lib: {
          entry: fileURLToPath(new URL("src/lib/certificate-generator.ts", project)),
          name: "CertificateRenderer", formats: ["iife"],
        },
      },
    }),
    Promise.all(fontAssets.map(async ([route, file, contentType]) => [
      route, { contentType, body: await readFile(new URL(file, project)) },
    ])),
    readdir(designRoot, { withFileTypes: true }).catch(() => []),
  ]);
  const designAssets = await Promise.all(designFiles
    .filter((entry) => entry.isFile())
    .map(async (entry) => {
      const contentType = designTypes.get(entry.name.slice(entry.name.lastIndexOf(".")).toLowerCase());
      if (!contentType) return null;
      return [`/designs/${entry.name}`, {
        contentType,
        body: await readFile(new URL(entry.name, designRoot)),
      }];
    }));
  const output = (Array.isArray(built) ? built[0] : built).output.find((item) => item.type === "chunk");
  const builtAssets = new Map([
    ...fontFiles,
    ...designAssets.filter(Boolean),
    ["/", { contentType: "text/html; charset=utf-8", body: pageHtml }],
    ["/renderer.js", { contentType: "application/javascript", body: output.code }],
  ]);
  let browser;

  async function open({ signal }) {
    signal.throwIfAborted();
    if (!browser?.isConnected()) browser = await chromium.launch({ headless: true, channel });
    const context = await browser.newContext({ serviceWorkers: "block" });
    const stop = () => void context.close().catch(() => {});
    let result;
    signal.addEventListener("abort", stop, { once: true });
    try {
      signal.throwIfAborted();
      await context.route("**/*", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.protocol === "data:" || url.protocol === "blob:") return route.continue();
        if (url.origin !== origin) {
          return allowedOrigins.includes(url.origin) || publicAsset(url)
            ? route.continue()
            : route.abort();
        }
        const asset = builtAssets.get(url.pathname);
        if (request.method() === "GET" && asset) return route.fulfill(asset);
        if (request.method() === "POST" && url.pathname === "/result" && !result) {
          result = request.postDataBuffer();
          return route.fulfill({ status: result ? 204 : 400 });
        }
        return route.abort();
      });
      const tab = await context.newPage();
      await tab.goto(origin + "/", { timeout: 30_000 });

      return {
        async prepare(config, verifyOrigin) {
          await tab.evaluate(async ({ config, verifyOrigin }) => {
            globalThis.__prepareCertificate = await globalThis.CertificateRenderer
              .prepareCertificateRenderer(config, verifyOrigin);
            return true;
          }, { config, verifyOrigin });
        },
        async render(data) {
          result = undefined;
          await tab.evaluate(async (data) => {
            const pdf = await globalThis.__prepareCertificate(data);
            const delivered = await fetch("/result", { method: "POST", body: pdf });
            if (!delivered.ok) throw new Error("Could not return the rendered PDF.");
          }, data);
          signal.throwIfAborted();
          if (!result || result.subarray(0, 5).toString() !== "%PDF-") {
            throw new Error("The renderer returned no PDF.");
          }
          return result;
        },
        async close() {
          signal.removeEventListener("abort", stop);
          await context.close().catch(() => {});
        },
      };
    } catch (error) {
      signal.removeEventListener("abort", stop);
      await context.close().catch(() => {});
      throw error;
    }
  }

  return { open, close: () => browser?.close() };
}
