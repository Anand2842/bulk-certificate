import { setTimeout as pause } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { createCertificateWorkerRenderer } from "./certificate-worker-browser.mjs";

const bucket = "certificate-pdfs";
const certificateColumns = "id, verification_token, status, pdf_url, batch_id, organization_id, template_id";
const call = async (client, fn, args) => {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data;
};

class LeaseLost extends Error {}

const failureReason = (error) => {
  if (error?.code === "PT402") return "credits";
  if (error?.reason) return error.reason;
  return "render";
};

async function findCertificate(client, job, serial, templateId) {
  const { data: existing, error } = await client.from("certificates")
    .select(certificateColumns).eq("serial_number", serial).maybeSingle();
  if (error) throw Object.assign(new Error(error.message), { reason: "validation" });
  if (existing && (existing.batch_id !== job.id
    || existing.organization_id !== job.organization_id || existing.template_id !== templateId)) {
    throw Object.assign(new Error("Serial number belongs to another batch or design"), { reason: "validation" });
  }
  return existing;
}

async function insertDraft(client, job, row, design) {
  const { data, error: insertError } = await client.from("certificates").insert({
    organization_id: job.organization_id,
    template_id: design.template_id,
    batch_id: job.id,
    serial_number: row.serial_number,
    recipient_name: row.recipient_name,
    recipient_email: row.recipient_email || null,
    recipient_data: row.recipient_data ?? {},
    verification_fields: design.verification_fields ?? [],
    status: "draft",
    issued_at: design.config?.issueDate ?? new Date().toISOString(),
  }).select(certificateColumns).single();
  if (insertError) {
    if (insertError.code === "23505") {
      const concurrent = await findCertificate(client, job, row.serial_number, design.template_id);
      if (concurrent) return concurrent;
    }
    throw Object.assign(new Error(insertError.message), { code: insertError.code, reason: "validation" });
  }
  return data;
}

async function uploadCertificatePdf(client, job, certificate, bytes) {
  const path = `${job.organization_id}/${job.id}/${certificate.id}/${job.lease_token}.pdf`;
  const storage = client.storage.from(bucket);
  const { error } = await storage.upload(
    path,
    new Blob([bytes], { type: "application/pdf" }),
    { contentType: "application/pdf", cacheControl: "0" },
  );
  if (error) throw Object.assign(new Error(error.message), { reason: "storage" });

  let activated;
  try {
    activated = await call(client, "activate_certificate_generation_row", {
      _job_id: job.id, _lease_token: job.lease_token, _certificate_id: certificate.id,
    });
  } catch (error) {
    if (error.code === "PT402" || error.code === "PT409") await storage.remove([path]);
    error.reason = error.code === "PT409" ? "validation" : "storage";
    throw error;
  }
  if (!activated) {
    await storage.remove([path]);
    throw new LeaseLost("Certificate generation lease ended before publication.");
  }
}

export async function processCertificateGeneration({ client, renderer, verifyOrigin, stop, logger = console }) {
  let job;
  try {
    job = await call(client, "claim_certificate_generation_v2");
  } catch (error) {
    if (error.code !== "PGRST202" && error.code !== "42883") throw error;
    job = await call(client, "claim_certificate_generation");
  }
  if (!job) return false;
  const rows = Array.isArray(job.rows) ? job.rows : [];
  const lease = { _job_id: job.id, _lease_token: job.lease_token };
  const interrupt = new AbortController();
  const signal = AbortSignal.any([stop, interrupt.signal, AbortSignal.timeout(8 * 60 * 60_000)]);
  let generated = 0;
  let failed = 0;
  let consecutiveFailures = 0;
  let reason = "render";
  let artworkFailure;
  let heartbeat;
  let page;

  const renew = async () => {
    const current = await call(client, "update_certificate_generation", {
      ...lease, _generated: generated, _failed: failed,
    });
    if (!current) throw new LeaseLost("Certificate generation lease ended.");
  };

  const timer = setInterval(() => {
    if (heartbeat || signal.aborted) return;
    heartbeat = renew().catch((error) => interrupt.abort(error)).finally(() => { heartbeat = undefined; });
  }, 15_000);

  try {
    signal.throwIfAborted();
    const grouped = new Map();
    const versioned = job.config?.version === 2;
    if (versioned) {
      const designs = new Map((job.designs ?? []).map((design) => [design.template_id, design]));
      for (const row of rows) {
        const design = designs.get(row.template_id);
        if (!design) throw Object.assign(new Error("Missing recipient design snapshot"), { reason: "validation" });
        if (!grouped.has(design)) grouped.set(design, []);
        grouped.get(design).push(row);
      }
    } else {
      grouped.set(job, rows);
    }
    page = await renderer.open({ signal });
    if (!versioned) await page.prepare(job.config, verifyOrigin);

    for (const [design, batchRows] of grouped) {
      let needsPreparation = versioned;
      let preparationFailure;
      consecutiveFailures = 0;
      for (const row of batchRows) {
        signal.throwIfAborted();
        try {
          const existing = await findCertificate(client, job, row.serial_number, design.template_id);
          signal.throwIfAborted();
          if (existing?.status !== "active" || !existing.pdf_url) {
            if (needsPreparation) {
              needsPreparation = false;
              try {
                await page.prepare(design.config, verifyOrigin);
              } catch (error) {
                preparationFailure = error;
                artworkFailure = error;
                logger.warn("Could not prepare certificate design", job.id, design.template_id, failureReason(error));
              }
            }
            if (preparationFailure) throw preparationFailure;
            const certificate = existing ?? await insertDraft(client, job, row, design);
            signal.throwIfAborted();
            if (certificate.status !== "active" || !certificate.pdf_url) {
              const pdf = await page.render({
                recipientName: row.recipient_name,
                recipientEmail: row.recipient_email || undefined,
                recipientData: row.recipient_data ?? {},
                serialNumber: row.serial_number,
                verificationToken: certificate.verification_token,
              });
              await uploadCertificatePdf(client, job, certificate, pdf);
            }
          }
          generated += 1;
          consecutiveFailures = 0;
        } catch (error) {
          if (error instanceof LeaseLost) throw error;
          if (error?.code === "PT402") {
            reason = "credits";
            await call(client, "update_certificate_generation", {
              ...lease, _generated: generated, _failed: failed,
            });
            throw error;
          }
          signal.throwIfAborted();
          failed += 1;
          reason = failureReason(error);
          if (error !== preparationFailure) {
            logger.warn("Certificate generation failed", job.id, row.serial_number, reason);
          }
          if (error !== preparationFailure && ++consecutiveFailures >= 50) {
            await call(client, "update_certificate_generation", {
              ...lease, _generated: generated, _failed: failed,
            });
            throw Object.assign(new Error("Too many consecutive certificate failures"), { reason });
          }
        }
        const processed = generated + failed;
        if (processed % 25 === 0 || processed === rows.length) {
          await call(client, "update_certificate_generation", {
            ...lease, _generated: generated, _failed: failed,
          });
        }
      }
    }

    if (generated === 0 && artworkFailure) throw artworkFailure;
    clearInterval(timer);
    await heartbeat;
    signal.throwIfAborted();
    const finished = await call(client, "finish_certificate_generation", {
      ...lease, _generated: generated, _failed: failed, _reason: failed ? reason : null,
    });
    if (finished) logger.info("Issued certificate batch", job.id, generated, failed);
  } catch (error) {
    clearInterval(timer);
    await heartbeat;
    const cause = interrupt.signal.reason ?? error;
    if (!(cause instanceof LeaseLost)) {
      const failure = stop.aborted ? "interrupted" : failureReason(error);
      try {
        await call(client, "fail_certificate_generation", {
          ...lease, _reason: failure, _retry: failure !== "credits",
          _generated: generated, _failed: failed,
        });
      } catch {
        // Lease expiry lets another worker reclaim the batch.
        logger.warn("Could not record certificate generation failure", job.id);
      }
      logger.warn("Certificate generation interrupted", job.id, failure);
    }
  } finally {
    clearInterval(timer);
    await page?.close();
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

function monitorQueue(client) {
  let sampling;
  const sample = () => {
    if (sampling) return;
    sampling = call(client, "get_certificate_queue_health").then((health) => {
      const warn = health.oldest_wait_seconds >= 300 || health.repeated_failures > 0
        || health.storage_errors > 0 || health.credit_exhaustion > 0;
      const entry = JSON.stringify({ event: "certificate_queue_health", ...health });
      if (warn) console.warn(entry);
      else console.info(entry);
    }).catch(() => console.warn(JSON.stringify({ event: "certificate_queue_health_unavailable" })))
      .finally(() => { sampling = undefined; });
  };
  sample();
  const timer = setInterval(sample, 60_000);
  return async () => {
    clearInterval(timer);
    await sampling;
  };
}

async function main() {
  const url = getOrigin(process.env.SUPABASE_URL, "SUPABASE_URL");
  const credential = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!credential) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required on the worker.");
  const verifyOrigin = getOrigin(
    process.env.CERTIFICATE_VERIFY_ORIGIN || process.env.PRINT_VERIFY_ORIGIN,
    "CERTIFICATE_VERIFY_ORIGIN",
  );
  const client = createClient(url, credential, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      fetch: (input, init) => fetch(input, {
        ...init,
        signal: AbortSignal.any(init?.signal ? [AbortSignal.timeout(60_000), init.signal] : [AbortSignal.timeout(60_000)]),
      }),
    },
  });
  const renderer = await createCertificateWorkerRenderer({
    channel: process.env.CERTIFICATE_CHROMIUM_CHANNEL || process.env.PRINT_CHROMIUM_CHANNEL || undefined,
    allowedOrigins: [url],
  });
  const shutdown = new AbortController();
  process.once("SIGINT", () => shutdown.abort());
  process.once("SIGTERM", () => shutdown.abort());
  console.info("Certificate worker polling for queued batches.");
  const stopMonitoring = monitorQueue(client);
  let failures = 0;
  try {
    while (!shutdown.signal.aborted) {
      try {
        const worked = await processCertificateGeneration({
          client, renderer, verifyOrigin, stop: shutdown.signal,
        });
        failures = 0;
        if (!worked) await pause(2_500, undefined, { signal: shutdown.signal });
      } catch {
        if (shutdown.signal.aborted) break;
        console.warn("Certificate queue unavailable. Retrying.");
        failures += 1;
        await pause(Math.min(30_000, failures * 5_000), undefined, { signal: shutdown.signal }).catch(() => {});
      }
    }
  } finally {
    await Promise.all([renderer.close(), stopMonitoring()]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
