import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { build } from "vite";

const project = new URL("../", import.meta.url);
const origin = "http://127.0.0.1";
const fonts = [
  ["/fonts/noto-sans-print.ttf", "public/fonts/noto-sans-print.ttf", "font/ttf"],
  ["/fonts/dm-sans-latin.woff2", "public/fonts/dm-sans-latin.woff2", "font/woff2"],
  ["/fonts/dm-sans-latin-ext.woff2", "public/fonts/dm-sans-latin-ext.woff2", "font/woff2"],
  ["/fonts/noto-sans-devanagari.woff2", "src/assets/noto-sans-devanagari.woff2", "font/woff2"],
];
const pageHtml = [
  "<!doctype html><meta charset=utf-8><title>Print renderer</title>",
  "<style>",
  '@font-face{font-family:"DM Sans";font-weight:100 1000;src:url("/fonts/dm-sans-latin.woff2")}',
  '@font-face{font-family:"DM Sans";font-weight:100 1000;src:url("/fonts/dm-sans-latin-ext.woff2");unicode-range:U+0100-02FF,U+1D00-1EFF}',
  '@font-face{font-family:"Noto Sans Devanagari";font-weight:100 900;src:url("/fonts/noto-sans-devanagari.woff2");unicode-range:U+0900-097F,U+1CD0-1CFF,U+200C-200D,U+A8E0-A8FF}',
  "</style><script src=/renderer.js></script>",
].join("");

export async function createPrintWorkerRenderer({ channel } = {}) {
  const [built, fontFiles] = await Promise.all([
    build({
      configFile: false, publicDir: false, logLevel: "warn",
      build: {
        write: false, reportCompressedSize: false,
        lib: {
          entry: fileURLToPath(new URL("src/lib/print-renderer.ts", project)),
          name: "PrintRenderer", formats: ["iife"],
        },
      },
    }),
    Promise.all(fonts.map(async ([route, file, contentType]) => [
      route, { contentType, body: await readFile(new URL(file, project)) },
    ])),
  ]);
  const output = (Array.isArray(built) ? built[0] : built).output.find((item) => item.type === "chunk");
  const builtAssets = new Map([
    ...fontFiles,
    ["/", { contentType: "text/html; charset=utf-8", body: pageHtml }],
    ["/renderer.js", { contentType: "application/javascript", body: output.code }],
  ]);
  let browser;

  async function render({ order, rows, artwork, verifyOrigin, signal, onProgress }) {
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
        if (url.origin !== origin) return route.abort();
        const asset = builtAssets.get(url.pathname);
        if (request.method() === "GET" && asset) return route.fulfill(asset);
        if (request.method() === "GET" && url.pathname === "/artwork") {
          return route.fulfill({ contentType: "application/octet-stream", body: artwork });
        }
        if (request.method() === "POST" && url.pathname === "/result" && !result) {
          result = request.postDataBuffer();
          return route.fulfill({ status: result ? 204 : 400 });
        }
        return route.abort();
      });
      const tab = await context.newPage();
      await tab.exposeFunction("reportPrintProgress", onProgress);
      await tab.goto(origin + "/", { timeout: 30_000 });
      await tab.evaluate(async ({ options, attendees, publicOrigin }) => {
        const source = await fetch("/artwork");
        if (!source.ok) throw new Error("Could not load print artwork.");
        const pdf = await globalThis.PrintRenderer.renderPrintPdf(options, await source.blob(), attendees, publicOrigin, {
          onProgress: (done) => void globalThis.reportPrintProgress(done),
        });
        const delivered = await fetch("/result", { method: "POST", body: pdf });
        if (!delivered.ok) throw new Error("Could not return the rendered PDF.");
      }, { options: order, attendees: rows, publicOrigin: verifyOrigin });
      signal.throwIfAborted();
      if (!result || result.subarray(0, 5).toString() !== "%PDF-") throw new Error("The renderer returned no PDF.");
      return result;
    } finally {
      signal.removeEventListener("abort", stop);
      await context.close().catch(() => {});
    }
  }

  return { render, close: () => browser?.close() };
}

