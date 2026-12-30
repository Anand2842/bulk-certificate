import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const productionRef = "bynzdodoqpandvfjfyrr";
const failures = [];
const warnings = [];

function fail(message) {
  failures.push(message);
}

function warn(message) {
  warnings.push(message);
}

function parseUrl(value) {
  try {
    return new URL(value);
  } catch {
    return undefined;
  }
}

function projectRef(value) {
  const url = parseUrl(value);
  if (!url || !url.hostname.endsWith(".supabase.co")) return undefined;
  return url.hostname.slice(0, -".supabase.co".length);
}

function checkStagingUrl(value, name, required) {
  if (!value) {
    if (required) fail(`${name} is required.`);
    return;
  }
  const url = parseUrl(value);
  if (!url) {
    fail(`${name} must be a valid URL.`);
    return;
  }
  if (url.protocol !== "https:") fail(`${name} must use HTTPS.`);
  if (url.hostname.includes(productionRef)) fail(`${name} must not target the production project.`);
}

const envFile = [".env.staging.local", ".env.staging"].find((name) => existsSync(resolve(root, name)));
if (envFile) {
  try {
    process.loadEnvFile(resolve(root, envFile));
  } catch {
    fail(`Could not load ${envFile}.`);
  }
}

checkStagingUrl(process.env.VITE_SUPABASE_URL, "VITE_SUPABASE_URL", true);

const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!publishableKey) {
  fail("VITE_SUPABASE_PUBLISHABLE_KEY is required.");
} else if (publishableKey.startsWith("sb_secret_") || publishableKey.includes("service_role")) {
  fail("VITE_SUPABASE_PUBLISHABLE_KEY must not contain a secret or service-role key.");
}

for (const name of Object.keys(process.env)) {
  if (name.startsWith("VITE_") && /SECRET|SERVICE_ROLE|PASSWORD/i.test(name)) {
    fail(`${name} must not be exposed to the frontend.`);
  }
}

if (process.env.VITE_GOOGLE_AUTH_ENABLED === "true") {
  warn("Google OAuth is enabled; configure the staging provider and redirect allow list before using it.");
}

const vercelConfigPath = resolve(root, "vercel.json");
if (!existsSync(vercelConfigPath)) {
  fail("vercel.json is required so direct Verify and Print Desk links resolve to the app.");
} else {
  try {
    const config = JSON.parse(readFileSync(vercelConfigPath, "utf8"));
    const hasSpaFallback = Array.isArray(config.rewrites)
      && config.rewrites.some((rewrite) => rewrite.destination === "/index.html");
    if (!hasSpaFallback) fail("vercel.json must rewrite unknown routes to /index.html.");
  } catch {
    fail("vercel.json is not valid JSON.");
  }
}

const migrationsDirectory = resolve(root, "supabase/migrations");
const migrations = readdirSync(migrationsDirectory)
  .filter((name) => name.endsWith(".sql"))
  .sort();
const requiredMigrations = [
  "20261207090000_certificate_output_fidelity.sql",
  "20261207110000_certificate_generation_jobs.sql",
  "20261207130000_certificate_queue_health.sql",
  "20261207140000_certificate_lease_activation.sql",
  "20261208090000_certificate_verification_profile.sql",
  "20261208100000_certificate_batch_designs.sql",
  "20261208110000_certificate_lifecycle.sql",
  "20261208120000_verification_funnel_analytics.sql",
  "20261227090000_qertiva_pricing_and_codes.sql",
  "20261227100000_issue_certificates_on_device.sql",
  "20261227110000_issuer_name_on_certificate.sql",
];
for (const name of requiredMigrations) {
  if (!migrations.includes(name)) fail(`Missing required migration ${name}.`);
}
const latestMigration = migrations.at(-1);
if (latestMigration < requiredMigrations.at(-1)) {
  fail(`Latest migration ${latestMigration} predates ${requiredMigrations.at(-1)}.`);
}

const workerUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const verifyOrigin = process.env.CERTIFICATE_VERIFY_ORIGIN;
if (!workerUrl) {
  warn("SUPABASE_URL is not set here; add it to the Railway worker environment.");
} else {
  checkStagingUrl(workerUrl, "SUPABASE_URL", true);
}
if (!serviceRoleKey) {
  warn("SUPABASE_SERVICE_ROLE_KEY is not set here; add it only to the Railway worker environment.");
}
if (!verifyOrigin) {
  warn("CERTIFICATE_VERIFY_ORIGIN is not set here; add the staging frontend origin to the Railway worker environment.");
} else {
  checkStagingUrl(verifyOrigin, "CERTIFICATE_VERIFY_ORIGIN", true);
  const origin = parseUrl(verifyOrigin);
  if (origin && ["localhost", "127.0.0.1"].includes(origin.hostname)) {
    warn("CERTIFICATE_VERIFY_ORIGIN points at localhost; use the hosted staging frontend.");
  }
}

const frontendProject = projectRef(process.env.VITE_SUPABASE_URL);
const workerProject = projectRef(workerUrl);
if (frontendProject && workerProject && frontendProject !== workerProject) {
  fail("The frontend and worker must use the same Supabase staging project.");
}

const linkedProjectPath = resolve(root, "supabase/.temp/linked-project.json");
if (existsSync(linkedProjectPath)) {
  try {
    const linked = JSON.parse(readFileSync(linkedProjectPath, "utf8"));
    if (linked.ref === productionRef) {
      warn("The local Supabase CLI is linked to production; relink it to staging before db push.");
    }
  } catch {
    warn("Could not read the linked Supabase project.");
  }
}

console.log("Staging preflight");
console.log(`Env file: ${envFile ?? "process environment"}`);
console.log(`Migrations: ${migrations.length}; latest ${latestMigration}`);

for (const message of warnings) console.warn(`WARN ${message}`);
for (const message of failures) console.error(`FAIL ${message}`);

if (failures.length) {
  console.error(`Staging preflight failed with ${failures.length} error(s).`);
  process.exitCode = 1;
} else {
  console.log("Staging preflight passed.");
}
