import { describe, expect, it } from "vitest";
import { fingerprint, languageLines, type Line } from "../../scripts/language-lines";
import { languages, reviews, type IndianLanguage } from "../../supabase/functions/_shared/languages.ts";
import vercel from "../../vercel.json";
import { pages } from "../site/entry";

const indian = languages.filter((language): language is typeof language & { code: IndianLanguage } => language.code !== "en");
const devanagari = /[\u0900-\u097f]/;
const script: Record<IndianLanguage, RegExp> = { hi: devanagari, mr: devanagari, bho: devanagari, ta: /[\u0b80-\u0bff]/, te: /[\u0c00-\u0c7f]/, kn: /[\u0c80-\u0cff]/, ml: /[\u0d00-\u0d7f]/, bn: /[\u0980-\u09ff]/ };
/** Words that would say a certificate is real. We only say that a record was found. */
const real = /असली|अस्सल|प्रामाणिक|वास्तविक|ख(रा|री|रे|ऱ्या) /;
const genuine: Record<IndianLanguage, RegExp> = { hi: real, mr: real, bho: real, ta: /உண்மையான|அசல்|நிஜ/, te: /నిజమైన|అసలైన|అసలు/, kn: /ನಿಜವಾದ|ಅಸಲಿ|ನೈಜ/, ml: /യഥാർത്ഥ|യഥാർഥ|അസ്സൽ/, bn: /আসল|খাঁটি|প্রকৃত|সত্যিকারের/ };
const cell = (text: string) => text.replace(/\|/g, "\\|");

/** The list of lines still waiting, written to docs. Update it with: npx vitest run src/lib/language-sign-off.test.ts -u */
const waiting = (name: string, code: IndianLanguage, lines: Record<string, Line[]>) => {
  const count = Object.values(lines).flat().length;
  const review = reviews[code];
  return [`# ${name}: lines waiting for a native speaker`, "",
    review ? `None. ${review.name} signed off all ${count} lines on ${review.date}.`
      : `**${count} lines, none signed off. No reviewer named yet.** Until then customers see English, and nothing public offers ${name}.`, "",
    `Wording fingerprint: \`${fingerprint(lines)}\`. Made by \`src/lib/language-sign-off.test.ts\`. Do not edit by hand.`, "",
    ...(review ? [] : Object.entries(lines).flatMap(([group, list]) => [`## ${group} (${list.length})`, "", `| Where | English | ${name} |`, "| --- | --- | --- |",
      ...list.map(({ id, english, text }) => `| ${cell(id)} | ${cell(english)} | ${cell(text)} |`), ""]))].join("\n").trimEnd() + "\n";
};

describe("sign-off by a native speaker", () => {
  it.each(indian)("lists every $name line still waiting", async ({ code, name }) => {
    await expect(waiting(name, code, languageLines(code))).toMatchFileSnapshot(`../../docs/language-sign-off-${name.toLowerCase()}.md`);
  });

  it("covers exactly the wording that was read, so a later change needs a new check", () => {
    for (const { code, name } of indian) {
      const lines = languageLines(code);
      if (reviews[code]) expect(reviews[code].wording, `${name} has changed since ${reviews[code].name} read it`).toBe(fingerprint(lines));
      const [group] = Object.keys(lines);
      const changed = { ...lines, [group]: lines[group].map((line, index) => index ? line : { ...line, text: `${line.text}.` }) };
      expect(fingerprint(changed)).not.toBe(fingerprint(lines));
    }
  });

  it("has wording in every place, and never calls a certificate genuine", () => {
    for (const { code } of indian) {
      for (const [group, lines] of Object.entries(languageLines(code))) for (const { id, text } of lines) {
        expect(text, `${code} ${group} ${id}`).toMatch(script[code]);
        expect(text, `${code} ${group} ${id}`).not.toMatch(genuine[code]);
      }
    }
  });

  it("sends the old Hindi page's visitors to the templates only while that page is on hold", () => {
    const { path, draft } = pages.find(({ path }) => path.endsWith("-hindi"))!;
    expect(vercel.redirects.some(({ source }) => source === path), "remove the redirect in vercel.json once Hindi is signed off").toBe(Boolean(draft));
  });
});
