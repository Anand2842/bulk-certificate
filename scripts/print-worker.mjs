import { setTimeout as pause } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { createPrintWorkerRenderer } from "./print-worker-browser.mjs";
import { createPressPdfRenderer } from "./print-press-pdf.mjs";
import { uploadPrintPdf } from "./print-worker-upload.mjs";

const bucket = "print-desk";
const errors = new Map([
  ["PT402", "credits"], ["PT409", "approval"], ["42501", "approval"],
  ["PRESS_PROFILE", "profile"], ["PRESS_PREFLIGHT", "preflight"], ["PRESS_STORAGE", "storage"],
]);
const call = async (client, fn, args) => {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data;
};

class LeaseLost extends Error {}

export async function processPrintGeneration({ client, renderer, upload, verifyOrigin, stop, logger = console, queue = "print_generation" }) {
  const job = await call(client, "claim_" + queue);
  if (!job) return false;
  const storage = client.storage.from(bucket);
  const lease = { _job_id: job.id, _lease_token: job.lease_token };
  const interrupt = new AbortController();
  const generationTimeout = 20 * 60_000;
  // Large press files can spend over a second per page applying the printer's profile.
  const timeout = queue === "print_press_export" ? generationTimeout + job.pages_total * 2_000 : generationTimeout;
  const signal = AbortSignal.any([stop, interrupt.signal, AbortSignal.timeout(timeout)]);
  let pages = 0;
  let uploading = false;
  let reason = "storage";
  let heartbeat;
  let uploadStarted = false;

  const readAsset = async (path) => {
    const { data, error } = await storage.download(path);
    if (error || !data) throw Object.assign(new Error("Print asset download failed."), { code: "PRESS_STORAGE" });
    return Buffer.from(await data.arrayBuffer());
  };

  const renew = async () => {
    const current = await call(client, "update_" + queue, {
      ...lease, _pages: pages, _uploading: uploading,
    });
    if (!current) throw new LeaseLost("Print generation lease ended.");
  };

  const timer = setInterval(() => {
    if (heartbeat || signal.aborted) return;
    heartbeat = renew().catch((error) => interrupt.abort(error)).finally(() => { heartbeat = undefined; });
  }, 15_000);

  const deleteStagedPdf = async () => {
    if (!uploadStarted) return;
    const { error } = await storage.remove([job.press_path]);
    if (error) logger.warn("Could not remove staged print PDF", job.id);
  };

  try {
    signal.throwIfAborted();
    const artwork = await readAsset(job.order.artwork_path);
    reason = "render";
    const pdf = await renderer.render({
      order: job.order, rows: job.rows, artwork, verifyOrigin, job, readAsset,
      signal, onProgress: (done) => { pages = done; },
    });
    signal.throwIfAborted();
    uploading = true;
    pages = job.pages_total ?? job.rows.length;
    reason = "storage";
    await renew();
    uploadStarted = true;
    await upload({ bucket, path: job.press_path, bytes: pdf, signal });
    clearInterval(timer);
    await heartbeat;
    signal.throwIfAborted();
    const finished = await call(client, "finish_" + queue, lease);
    if (finished) logger.info(queue === "print_generation" ? "Released print PDF" : "Completed PDF/X-4 export", job.id, pages);
    else await deleteStagedPdf();
  } catch (error) {
    clearInterval(timer);
    await heartbeat;
    const cause = interrupt.signal.reason ?? error;
    if (!(cause instanceof LeaseLost)) {
      const failure = stop.aborted ? "interrupted" : errors.get(error?.code) ?? reason;
      try {
        const recorded = await call(client, "fail_" + queue, {
          ...lease, _reason: failure, _retry: !["credits", "approval", "profile", "preflight"].includes(failure),
        });
        if (recorded) await deleteStagedPdf();
      } catch {
        // Lease expiry allows another worker to take the job if Supabase is unavailable.
        logger.warn("Could not record print job failure", job.id);
      }
      logger.warn("Print generation interrupted", job.id, failure);
    } else {
      await deleteStagedPdf();
    }
  } finally {
    clearInterval(timer);
  }
  return true;
}

function getOrigin(value, label) {
  if (!value) throw new Error(label + " is required.");
  const url = new URL(value);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(loopback && url.protocol === "http:"))
    || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error(label + " must be an HTTPS origin.");
  }
  return url.origin;
}

async function main() {
  const url = getOrigin(process.env.SUPABASE_URL, "SUPABASE_URL");
  const credential = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!credential) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required on the worker.");
  const verifyOrigin = getOrigin(process.env.PRINT_VERIFY_ORIGIN, "PRINT_VERIFY_ORIGIN");
  const storageOrigin = getOrigin(process.env.PRINT_STORAGE_ORIGIN ?? url, "PRINT_STORAGE_ORIGIN");
  const client = createClient(url, credential, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      fetch: (input, init) => fetch(input, {
        ...init,
        signal: AbortSignal.any(init?.signal ? [AbortSignal.timeout(60_000), init.signal] : [AbortSignal.timeout(60_000)]),
      }),
    },
  });
  const [renderer, pressRenderer] = await Promise.all([
    createPrintWorkerRenderer({ channel: process.env.PRINT_CHROMIUM_CHANNEL }),
    process.env.PRINT_GHOSTSCRIPT ? createPressPdfRenderer(process.env.PRINT_GHOSTSCRIPT) : undefined,
  ]);
  const shutdown = new AbortController();
  process.once("SIGINT", () => shutdown.abort());
  process.once("SIGTERM", () => shutdown.abort());
  console.info("Print worker polling for approved jobs.");
  if (pressRenderer) console.info("PDF/X-4 CMYK exports enabled.");
  const settings = {
    client, verifyOrigin, stop: shutdown.signal,
    upload: (args) => uploadPrintPdf({ ...args, storageOrigin, credential }),
  };
  let failures = 0;
  try {
    while (!shutdown.signal.aborted) {
      try {
        const generated = await processPrintGeneration({ ...settings, renderer });
        const converted = pressRenderer && !shutdown.signal.aborted
          && await processPrintGeneration({ ...settings, renderer: pressRenderer, queue: "print_press_export" });
        failures = 0;
        if (!generated && !converted) await pause(2_500, undefined, { signal: shutdown.signal });
      } catch {
        if (shutdown.signal.aborted) break;
        console.warn("Print queue unavailable. Retrying.");
        failures += 1;
        await pause(Math.min(30_000, failures * 5_000), undefined, { signal: shutdown.signal }).catch(() => {});
      }
    }
  } finally {
    await renderer.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

