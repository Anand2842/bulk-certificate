import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pageHeadings } from "../src/lib/extra-pages";
import { reportLabel, reportLabels } from "../src/lib/report-labels";
import designs from "../src/lib/sector-designs.json";
import { shareText } from "../src/lib/share-captions";
import { commonNames, suggestName } from "../src/lib/transliterate";
import { languageDate, verifyText } from "../src/lib/verify-languages";
import { deliveryText } from "../supabase/functions/_shared/delivery-languages.ts";
import { languages, type IndianLanguage } from "../supabase/functions/_shared/languages.ts";

/** `id` says where the line is used. `english` is empty where the line has no English twin. */
export type Line = { id: string; english: string; text: string };

const flat = (value: string | object, path: string[] = []): [string, string][] =>
  typeof value === "string" ? [[path.join(" · "), value]] : Object.entries(value).flatMap(([key, item]) => flat(item, [...path, key]));
const pair = (english: object, translated: object): Line[] => {
  const words = Object.fromEntries(flat(translated));
  return flat(english).filter(([id]) => !id.startsWith("results · expired")).map(([id, line]) => ({ id, english: line, text: words[id] })); // "expired" repeats "ended"
};

/** The numbered lines under each language's heading. */
export const numbered = (text: string) => Object.fromEntries(text.split(/^## /m).slice(1)
  .map((section) => [section.split("\n")[0], [...section.matchAll(/^\d+\. (.+)$/gm)].map(([, line]) => line)]));

/** The public certificate pages have Hindi wording to copy. They are written in Devanagari for Hindi only. */
const website = (): Line[] => [...new Set([...readFileSync("src/site/certificate-pages.tsx", "utf8")
  .matchAll(/"([^"\n]*[\u0900-\u097f][^"\n]*)"|>([^<>{}\n]*[\u0900-\u097f][^<>{}\n]*)</g)].map(([, quoted, text]) => quoted ?? text))]
  .map((text, index) => ({ id: String(index + 1), english: "", text }));

/** Every line in a language that a native speaker has to read before customers see any of it. */
export function languageLines(code: IndianLanguage): Record<string, Line[]> {
  const { name } = languages.find((language) => language.code === code)!;
  const answers = (file: string): Line[] => {
    const replies = numbered(readFileSync(file, "utf8"));
    return replies.English.map((english, index) => ({ id: String(index + 1), english, text: replies[name][index] }));
  };
  return {
    "Certificate designs": designs.filter(({ lang }) => lang === code).flatMap((design) =>
      (["title", "intro", "line", "sampleName", "sampleDetail", "sampleDate"] as const).map((part) => ({ id: `${design.id} · ${part}`, english: "", text: design[part] }))),
    "Verification page and offer card": [...pair(verifyText("en"), verifyText(code)),
      { id: "date", english: languageDate("2027-08-05", "en"), text: languageDate("2027-08-05", code) }],
    "Emails and WhatsApp": pair(deliveryText("en"), deliveryText(code)),
    "Marksheets, letters and reports": pair(pageHeadings.en, pageHeadings[code]),
    "Captions and pictures for sharing": pair(shareText("en"), shareText(code)),
    "Labels in the saved report": reportLabels.map((english, index) => ({ id: String(index + 1), english, text: reportLabel(english, code) })),
    "Suggested spellings of names": commonNames.map((typed) => ({ id: typed, english: typed, text: suggestName(typed, code) })),
    ...(code === "hi" && { "Website pages": website() }),
    "Support replies": answers("docs/support-replies.md"),
    "Replies about an institute's own sending address": answers("docs/sender-replies.md"),
  };
}

/** Changes when any line does. */
export const fingerprint = (lines: Record<string, Line[]>) =>
  createHash("sha256").update(JSON.stringify(Object.entries(lines).map(([group, list]) => [group, list.map(({ id, text }) => [id, text])]))).digest("hex").slice(0, 12);
