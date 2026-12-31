// Checks that the live site is up and can answer a QR scan. Exits with an error if not, so whatever runs it can raise the alarm.
// node scripts/live-check.mjs https://qertiva.vercel.app
const site = process.argv[2];
const problems = [];

async function check(name, run) {
  for (let attempt = 1; ; attempt += 1) {
    try { await run(); console.log(`ok    ${name}`); return; } catch (error) {
      if (attempt === 3) { problems.push(name); console.log(`FAIL  ${name}: ${error.message}`); return; }
      await new Promise((resolve) => setTimeout(resolve, 10_000)); // One dropped request is not an outage.
    }
  }
}
async function read(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(20_000) });
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${text.slice(0, 200)}`);
  return text;
}

const pages = [["/", "Qertiva"], ["/login", "Qertiva"], ["/terms", "Terms"]].map(([path, words]) =>
  check(`page ${path}`, async () => { if (!(await read(site + path)).includes(words)) throw new Error("the page is not what it should be"); }));
const scan = check("a QR scan gets an answer from the database", async () => {
  // The public address and key are in the site's own files, so this always tests what visitors use.
  const files = [...(await read(`${site}/verify`)).matchAll(/assets\/[\w-]+\.js/g)].map(([file]) => file);
  const code = (await Promise.all([...new Set(files)].map((file) => read(`${site}/${file}`)))).join("\n");
  const database = code.match(/https:\/\/[a-z0-9]+\.supabase\.co/)?.[0];
  const key = code.match(/sb_publishable_[\w-]+|eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/)?.[0];
  if (!database || !key) throw new Error("the site files do not name a database");
  const answer = JSON.parse(await read(`${database}/rest/v1/rpc/get_certificate_verification_page`, {
    method: "POST", headers: { apikey: key, "content-type": "application/json" }, body: JSON.stringify({ _token: "live-check-no-such-code" }),
  }));
  if (!Array.isArray(answer) || answer.length) throw new Error("a code that does not exist was not reported as unknown");
});
await Promise.all([...pages, scan]);
if (problems.length) process.exit(1);
