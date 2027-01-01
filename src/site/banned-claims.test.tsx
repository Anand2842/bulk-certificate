import { readdirSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FREE_CERTIFICATES } from "@/lib/pricing";
import { languages } from "@/lib/verify-languages";
import { pages, renderHome, renderPage } from "./entry";

/** Old or unproven claims that must not come back. If a decision changes, change it here first. */
const banned: Record<string, RegExp> = {
  "old free allowance": /\b(25|250) (trial )?(certificates )?free|free 250\b/i,
  "one-year QR code": /\b(one|1|12)[- ](year|month)s? (of )?(QR|validity|verif)|\bvalid(ity)? (for )?(one|1) year/i,
  "extension fee": /(?<!\bno (additional or )?)\b(extension|renewal) (fee|credit|charge)/i,
  "GST added": /\+ ?(18% )?GST|\bplus GST/i,
  "GST invoice": /(?<!\b(no|not|not a) )\bGST (tax )?invoice/i,
  "GST input credit": /(?<!\bno )\binput tax credit|\bclaim (your |the )?(ITC|GST)\b|\bITC (available|eligible|benefit)/i,
  "demo booking": /\b(book|schedule|request|arrange) (a|your) (free )?(demo|call)\b/i,
  speed: /(?<!again )\bin (just |under |less than |about )*(a few |a couple of |\d+ )?(seconds|minutes)\b|\binstant(ly)? (verif|check|certif|issu|generat|proof)|\bverif\w* instantly/i,
  "made-up numbers": /\b(trusted|loved|used) by (over |more than )?(\d|hundreds|thousands|leading|top)|\d\+ (happy |institut|organi[sz]ations|customers|users)/i,
  "MIT licence": /\bMIT\b/,
  CertifyPro: /certify ?pro(?!:design:v1)/i, // The exception is part of saved design ids, never shown. Changing it would change them.
  "verified genuine": /\bverified (as )?genuine|(?<!never say )\b(certificate|it) (is|was) genuine/i,
  cheapest: /\bcheapest\b|\blowest price/i,
  "white label": /\bwhite.?label(?! the service without)/i, // The Terms forbid it.
};
const found = (text: string) => Object.entries(banned).flatMap(([name, pattern]) => { const match = text.match(pattern); return match ? [`${name}: "${match[0]}"`] : []; });

/** Everything a customer or a visitor to the public code can read. Tests and pages on hold are left out. */
const files = ["index.html", "README.md", "package.json", ...["src", "supabase/functions", "public", "docs"].flatMap((folder) => readdirSync(folder, { recursive: true }).map((name) => `${folder}/${name}`))]
  .filter((file) => /\.(tsx?|json|html|md|csv|svg|txt)$/.test(file) && !/\.test\.|\.draft\.|codex-reports|OFL/.test(file) && statSync(file).isFile());

describe("banned claims", () => {
  it("are not in the website, the emails, the help or the public documents", () => {
    for (const expected of ["src/pages/Billing.tsx", "src/site/legal-pages.tsx", "supabase/functions/_shared/issuer-message.ts", "docs/support-replies.md"]) expect(files).toContain(expected);
    expect(files.flatMap((file) => found(readFileSync(file, "utf8").replace(/\s+/g, " ")).map((claim) => `${file} ${claim}`))).toEqual([]);
  });

  it("are not in the finished pages, where a claim can be split across elements", () => {
    const text = (markup: string) => markup.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    const surfaces = [["/", renderHome().html], ...pages.filter(({ path, draft }) => !draft || ["/terms", "/privacy", "/refunds", "/about", "/contact"].includes(path)).map((page) => [page.path, renderPage(page)])];
    expect(surfaces.flatMap(([path, markup]) => found(text(markup)).map((claim) => `${path} ${claim}`))).toEqual([]);
    expect(FREE_CERTIFICATES).toBe(100);
  });

  it("do not offer a language that no native speaker has signed off", () => {
    const waiting = languages.filter(({ signedOff }) => !signedOff).flatMap(({ name, nativeName }) => [name, nativeName]);
    const surfaces = [["index.html", readFileSync("index.html", "utf8")], ["/", renderHome().html],
      ...pages.filter(({ draft }) => !draft).map((page) => [page.path, `${page.title} ${page.description} ${JSON.stringify(page.faqs ?? [])} ${renderPage(page)}`])];
    expect(waiting).toContain("Hindi");
    expect(surfaces.flatMap(([path, markup]) => waiting.filter((name) => new RegExp(name, "i").test(markup)).map((name) => `${path} ${name}`))).toEqual([]);
  });

  it.each([
    "250 free certificates a year", "25 free trial certificates", "Get 250 certificates free", "One-year QR validity", "Each code is valid for 1 year", "1 year verification", "A small extension fee applies", "₹999 + GST", "₹999 plus GST",
    "Download your GST invoice", "Claim input tax credit on every pack", "Claim ITC", "Book a demo", "Schedule a free demo", "Certificates in seconds", "500 certificates in under 2 seconds", "Instant verification", "Verify instantly", "Trusted by 500 institutes", "2,000+ institutes",
    "Released under the MIT licence", "CertifyPro", "Verified genuine", "This certificate is genuine", "The cheapest way to issue", "White-label pages",
  ])("would catch “%s”", (claim) => expect(found(claim)).not.toEqual([]));

  it.each(["No GST charged. A payment receipt, not a GST tax invoice.", "There is no input tax credit to claim.", "There is no GST invoice.", "Lifetime QR verification, no renewal fee.", "Free demo class", "Try again in 15 minutes.", "100 free certificates a year", "Enterprise is for 10,000+ certificates"])(
    "allows “%s”", (line) => expect(found(line)).toEqual([]));
});
