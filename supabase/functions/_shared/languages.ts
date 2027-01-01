export type LanguageCode = "en" | "hi" | "mr" | "ta" | "te" | "kn" | "ml" | "bn" | "bho";
export type IndianLanguage = Exclude<LanguageCode, "en">;

/**
 * A language is offered to customers only after a named native speaker has checked it.
 * To sign one off, replace null with { name, date, wording } from their page of scripts/language-review.mjs. Nothing else switches it on.
 * `wording` is the fingerprint of the lines they read. Change a line later and a test asks for the language to be checked again.
 */
export const reviews: Record<IndianLanguage, { name: string; date: string; wording: string } | null> = {
  hi: null, mr: null, ta: null, te: null, kn: null, ml: null, bn: null, bho: null,
};

const names: [IndianLanguage, string, string][] = [
  ["hi", "Hindi", "हिन्दी"], ["mr", "Marathi", "मराठी"], ["ta", "Tamil", "தமிழ்"],
  ["te", "Telugu", "తెలుగు"], ["kn", "Kannada", "ಕನ್ನಡ"], ["ml", "Malayalam", "മലയാളം"],
  ["bn", "Bengali", "বাংলা"], ["bho", "Bhojpuri", "भोजपुरी"],
];

export const languages: { code: LanguageCode; name: string; nativeName: string; signedOff: boolean }[] = [
  { code: "en", name: "English", nativeName: "English", signedOff: true },
  ...names.map(([code, name, nativeName]) => ({ code, name, nativeName, signedOff: reviews[code] !== null })),
];

export const isSignedOff = (code: string) => languages.some((language) => language.code === code && language.signedOff);

/** The language to use for a certificate or visitor: theirs once it is signed off, English until then. */
export const shownLanguage = (code: string | null | undefined) => (code && isSignedOff(code) ? code : "en") as LanguageCode;

/** For dates. Browsers write Bhojpuri dates back to front, and its months are the Hindi ones. */
export const dateLocale = (code: LanguageCode) => code === "en" ? "en-GB" : `${code === "bho" ? "hi" : code}-IN-u-nu-latn`;

/** Fills {name} style gaps. */
export const fillText = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (gap, key) => values[key] ?? gap);
