import { normalizeSpreadsheetLabel, type RecipientRow } from "./certificate-issuance";
import { sanitizeText } from "./certificate-layout";
import type { LanguageCode } from "../../supabase/functions/_shared/languages.ts";

export const pageKinds = {
  marksheet: "Marksheet",
  completion: "Course completion record",
  internship: "Internship letter",
  assessment: "Assessment report",
} as const;
export type PageKind = keyof typeof pageKinds;

/** What a spreadsheet column is on the page. A subject's columns are joined by the subject's name. */
export const columnRoles = {
  skip: "Leave out", marks: "Subject marks", outOf: "Subject: out of", grade: "Subject grade", credits: "Subject credits", detail: "Detail line", remarks: "Remarks",
} as const;
export type ColumnRole = keyof typeof columnRoles;
const subjectRoles = ["marks", "outOf", "grade", "credits"] as const;

/** A page as the issuer sets it up, with spreadsheet headings. */
export interface PageDraft { id: string; kind: PageKind; title: string; language: LanguageCode; body: string; signedBy: string; roles: Record<string, ColumnRole> }

/** A page as it is saved with the batch, with the keys of the recipient's data. The database checks the plan's limit. */
export interface ExtraPage {
  kind: PageKind;
  title: string;
  /** The second language of the headings. English alone when left out. */
  language?: LanguageCode;
  body?: string;
  signedBy?: string;
  subjects: ({ name: string } & Partial<Record<typeof subjectRoles[number], string>>)[];
  details: { label: string; key: string }[];
  remarks?: string;
}

export const maxSubjects = 24;
export const maxDetails = 12;
export const pageLimit = (plan?: string) => plan === "growth" ? 1 : plan === "institute" || plan === "enterprise" ? 10 : 0;

const endings: [ColumnRole, RegExp][] = [
  ["outOf", /[\s_-]+(out[\s_-]*of|max(imum)?([\s_-]*marks)?|total[\s_-]*marks)$/i],
  ["marks", /[\s_-]+(marks?|score|obtained)$/i],
  ["grade", /[\s_-]+grade$/i],
  ["credits", /[\s_-]+credits?$/i],
];
const subjectName = (header: string) => {
  for (const [, ending] of endings) if (ending.test(header)) return header.replace(ending, "").replace(/_/g, " ").trim();
  return header.replace(/_/g, " ").trim();
};
const readable = (header: string) => sanitizeText(header.replace(/_/g, " "));

/** A first guess at each column, for the issuer to correct. */
export function guessRole(header: string, kind: PageKind, rows: RecipientRow[]): ColumnRole {
  if (kind === "internship") return "skip"; // a letter uses its columns inside the sentences
  if (/remark|comment|feedback/i.test(header)) return "remarks";
  if (/^(total|overall|final)\b/i.test(header)) return "detail";
  for (const [role, ending] of endings) if (ending.test(header)) return role;
  if (kind === "completion" || /attendance|roll|enrol|regist|percent|total|rank|year|date|age\b|batch|\bid\b|\bno\b|%/i.test(header)) return "detail";
  const values = rows.slice(0, 50).map((row) => row[header]?.trim()).filter(Boolean);
  return values.length && values.every((value) => /^\d{1,3}(\.\d+)?$/.test(value!)) ? "marks" : "detail";
}

const bodies: Partial<Record<PageKind, string>> = {
  completion: "This is to record that {{recipient_name}} has completed {{Course}} at {{issuer}}.",
  internship: "This is to certify that {{recipient_name}} worked with {{issuer}} as an intern in the role of {{Role}}, from {{Start date}} to {{End date}}.\n\nWe thank them for their work and wish them well.",
};

export function newPage(kind: PageKind, headers: string[], rows: RecipientRow[]): PageDraft {
  return { id: crypto.randomUUID(), kind, title: pageKinds[kind], language: "en", body: bodies[kind] ?? "", signedBy: "",
    roles: Object.fromEntries(headers.map((header) => [header, guessRole(header, kind, rows)])) };
}

const gap = /\{\{([^{}]+)\}\}/g;
const findHeader = (name: string, headers: string[]) => headers.find((header) => normalizeSpreadsheetLabel(header) === normalizeSpreadsheetLabel(name));
const fixedGaps = ["recipient_name", "issuer"];
const fixedGap = (name: string, nameColumn: string) => findHeader(name, fixedGaps) ?? (nameColumn && findHeader(name, [nameColumn]) ? "recipient_name" : undefined);

/** What stops this page from being issued, in words for the issuer. */
export function pageProblems(page: PageDraft, headers: string[], nameColumn: string) {
  const used = (role: ColumnRole) => headers.filter((header) => page.roles[header] === role);
  const missing = [...page.body.matchAll(gap)].map(([, name]) => name.trim()).filter((name) => !fixedGap(name, nameColumn) && !findHeader(name, headers));
  const subjects = new Set(subjectRoles.flatMap((role) => used(role).map(subjectName)));
  const twice = subjectRoles.flatMap((role) => used(role).map((header) => `${role}:${subjectName(header).toLowerCase()}`)).some((item, index, all) => all.indexOf(item) !== index);
  return [
    !page.title.trim() && "Give this page a title.",
    missing.length > 0 && `Your spreadsheet has no column called ${[...new Set(missing)].join(", ")}. Change the text or the file.`,
    subjects.size > maxSubjects && `A page holds ${maxSubjects} subjects. This one has ${subjects.size}.`,
    used("detail").length > maxDetails && `A page holds ${maxDetails} detail lines. This one has ${used("detail").length}.`,
    used("remarks").length > 1 && "Choose one column for remarks.",
    twice && "Two columns have the same subject and the same use. Leave one out.",
    !page.body.trim() && !Object.keys(page.roles).some((header) => headers.includes(header) && page.roles[header] !== "skip") && "This page is empty. Choose at least one column.",
  ].filter((problem): problem is string => Boolean(problem));
}

/** The columns a page prints, so their values are saved with each recipient. */
export const pageHeaders = (page: PageDraft, headers: string[]) => headers.filter((header) =>
  (page.roles[header] ?? "skip") !== "skip" || [...page.body.matchAll(gap)].some(([, name]) => findHeader(name, [header])));

export function buildPage(page: PageDraft, headers: string[], nameColumn: string, keyOf: (header: string) => string): ExtraPage {
  const subjects = new Map<string, ExtraPage["subjects"][number]>();
  for (const header of headers) {
    const role = page.roles[header];
    if (!subjectRoles.some((item) => item === role)) continue;
    const name = sanitizeText(subjectName(header));
    const subject = subjects.get(name.toLowerCase()) ?? { name };
    subjects.set(name.toLowerCase(), { ...subject, [role]: keyOf(header) });
  }
  const remarks = headers.find((header) => page.roles[header] === "remarks");
  const body = page.body.trim().replace(gap, (whole, name: string) => {
    const fixed = fixedGap(name, nameColumn);
    const header = findHeader(name, headers);
    return fixed ? `{{${fixed}}}` : header ? `{{${keyOf(header)}}}` : whole;
  });
  return {
    kind: page.kind, title: sanitizeText(page.title),
    ...(page.language !== "en" && { language: page.language }),
    ...(body && { body }), ...(page.signedBy.trim() && { signedBy: sanitizeText(page.signedBy) }),
    subjects: [...subjects.values()],
    details: headers.filter((header) => page.roles[header] === "detail").map((header) => ({ label: readable(header), key: keyOf(header) })),
    ...(remarks && { remarks: keyOf(remarks) }),
  };
}

/** Fills a page's sentences for one recipient. */
export const fillBody = (body: string, values: Record<string, string>) => body.replace(gap, (_, key: string) => sanitizeText(values[key.trim()]));

export type Headings = Record<PageKind | "issuedTo" | "issuedOn" | "code" | "subject" | "marks" | "outOf" | "grade" | "credits" | "remarks" | "signature", string>;
/** Printed beside the English headings. Drafts until a native speaker signs the language off, like every other translation. */
export const pageHeadings: Record<LanguageCode, Headings> = {
  en: { marksheet: "Marksheet", completion: "Course completion record", internship: "Internship letter", assessment: "Assessment report", issuedTo: "Issued to", issuedOn: "Issued on", code: "Certificate ID", subject: "Subject", marks: "Marks", outOf: "Out of", grade: "Grade", credits: "Credits", remarks: "Remarks", signature: "Authorised signature" },
  hi: { marksheet: "अंक पत्र", completion: "पाठ्यक्रम पूर्णता विवरण", internship: "इंटर्नशिप पत्र", assessment: "मूल्यांकन रिपोर्ट", issuedTo: "किसे जारी किया गया", issuedOn: "जारी करने की तारीख", code: "प्रमाणपत्र कोड", subject: "विषय", marks: "प्राप्तांक", outOf: "पूर्णांक", grade: "ग्रेड", credits: "क्रेडिट", remarks: "टिप्पणी", signature: "अधिकृत हस्ताक्षर" },
  mr: { marksheet: "गुणपत्रिका", completion: "अभ्यासक्रम पूर्णता नोंद", internship: "इंटर्नशिप पत्र", assessment: "मूल्यमापन अहवाल", issuedTo: "कोणाला दिले", issuedOn: "दिल्याची तारीख", code: "प्रमाणपत्र कोड", subject: "विषय", marks: "मिळालेले गुण", outOf: "एकूण गुण", grade: "श्रेणी", credits: "क्रेडिट", remarks: "शेरा", signature: "अधिकृत स्वाक्षरी" },
  ta: { marksheet: "மதிப்பெண் பட்டியல்", completion: "பயிற்சி நிறைவுப் பதிவு", internship: "உள்ளகப் பயிற்சிக் கடிதம்", assessment: "மதிப்பீட்டு அறிக்கை", issuedTo: "பெறுபவர்", issuedOn: "வழங்கிய தேதி", code: "சான்றிதழ் குறியீடு", subject: "பாடம்", marks: "மதிப்பெண்", outOf: "மொத்தம்", grade: "தரம்", credits: "கிரெடிட்", remarks: "குறிப்பு", signature: "அங்கீகரிக்கப்பட்ட கையொப்பம்" },
  te: { marksheet: "మార్కుల జాబితా", completion: "కోర్సు పూర్తి రికార్డు", internship: "ఇంటర్న్‌షిప్ లేఖ", assessment: "మూల్యాంకన నివేదిక", issuedTo: "గ్రహీత", issuedOn: "జారీ చేసిన తేదీ", code: "సర్టిఫికెట్ కోడ్", subject: "సబ్జెక్టు", marks: "మార్కులు", outOf: "మొత్తం", grade: "గ్రేడ్", credits: "క్రెడిట్లు", remarks: "వ్యాఖ్యలు", signature: "అధీకృత సంతకం" },
  kn: { marksheet: "ಅಂಕಪಟ್ಟಿ", completion: "ಕೋರ್ಸ್ ಪೂರ್ಣಗೊಂಡ ದಾಖಲೆ", internship: "ಇಂಟರ್ನ್‌ಶಿಪ್ ಪತ್ರ", assessment: "ಮೌಲ್ಯಮಾಪನ ವರದಿ", issuedTo: "ಪಡೆದವರು", issuedOn: "ನೀಡಿದ ದಿನಾಂಕ", code: "ಪ್ರಮಾಣಪತ್ರ ಕೋಡ್", subject: "ವಿಷಯ", marks: "ಅಂಕಗಳು", outOf: "ಒಟ್ಟು", grade: "ಗ್ರೇಡ್", credits: "ಕ್ರೆಡಿಟ್", remarks: "ಟಿಪ್ಪಣಿ", signature: "ಅಧಿಕೃತ ಸಹಿ" },
  ml: { marksheet: "മാർക്ക് പട്ടിക", completion: "കോഴ്സ് പൂർത്തീകരണ രേഖ", internship: "ഇന്റേൺഷിപ്പ് കത്ത്", assessment: "മൂല്യനിർണ്ണയ റിപ്പോർട്ട്", issuedTo: "ലഭിച്ചയാൾ", issuedOn: "നൽകിയ തീയതി", code: "സർട്ടിഫിക്കറ്റ് കോഡ്", subject: "വിഷയം", marks: "മാർക്ക്", outOf: "ആകെ", grade: "ഗ്രേഡ്", credits: "ക്രെഡിറ്റ്", remarks: "അഭിപ്രായം", signature: "അംഗീകൃത ഒപ്പ്" },
  bn: { marksheet: "মার্কশিট", completion: "কোর্স সমাপ্তির বিবরণ", internship: "ইন্টার্নশিপ পত্র", assessment: "মূল্যায়ন প্রতিবেদন", issuedTo: "প্রাপক", issuedOn: "প্রদানের তারিখ", code: "সার্টিফিকেট কোড", subject: "বিষয়", marks: "প্রাপ্ত নম্বর", outOf: "পূর্ণমান", grade: "গ্রেড", credits: "ক্রেডিট", remarks: "মন্তব্য", signature: "অনুমোদিত স্বাক্ষর" },
  bho: { marksheet: "अंक पत्र", completion: "कोर्स पूरा होखे के बिबरन", internship: "इंटर्नशिप पत्र", assessment: "मूल्यांकन रिपोर्ट", issuedTo: "केकरा के जारी भइल", issuedOn: "जारी करे के तारीख", code: "प्रमाणपत्र कोड", subject: "बिसय", marks: "मिलल अंक", outOf: "पूरा अंक", grade: "ग्रेड", credits: "क्रेडिट", remarks: "टिप्पणी", signature: "अधिकृत दस्तखत" },
};
