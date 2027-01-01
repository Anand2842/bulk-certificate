export type LanguageCode = "en" | "hi" | "mr" | "ta" | "te" | "kn" | "ml" | "bn";
export type IndianLanguage = Exclude<LanguageCode, "en">;

/**
 * A language is offered to customers only after it has been reviewed.
 * To sign one off, replace null with { date, wording } from its page of scripts/language-review.mjs. Nothing else switches it on.
 * Never write down who reviewed it.
 * `wording` is the fingerprint of the lines they read. Change a line later and a test asks for the language to be checked again.
 */
export const reviews: Record<IndianLanguage, { date: string; wording: string } | null> = {
  hi: { date: "2027-01-01", wording: "6ff32f9bceff" },
  mr: { date: "2027-01-01", wording: "d6ddc2c347fb" },
  ta: { date: "2027-01-01", wording: "7064533deab2" },
  te: { date: "2027-01-01", wording: "6a8899b83aa2" },
  kn: { date: "2027-01-01", wording: "c86ee7a3e25a" },
  ml: { date: "2027-01-01", wording: "8216aaed9592" },
  bn: { date: "2027-01-01", wording: "dc8b469b8af1" },
};

const names: [IndianLanguage, string, string][] = [
  ["hi", "Hindi", "हिन्दी"], ["mr", "Marathi", "मराठी"], ["ta", "Tamil", "தமிழ்"],
  ["te", "Telugu", "తెలుగు"], ["kn", "Kannada", "ಕನ್ನಡ"], ["ml", "Malayalam", "മലയാളം"],
  ["bn", "Bengali", "বাংলা"],
];

export const languages: { code: LanguageCode; name: string; nativeName: string; signedOff: boolean }[] = [
  { code: "en", name: "English", nativeName: "English", signedOff: true },
  ...names.map(([code, name, nativeName]) => ({ code, name, nativeName, signedOff: reviews[code] !== null })),
];

export const isSignedOff = (code: string) => languages.some((language) => language.code === code && language.signedOff);

/** The language to use for a certificate or visitor: theirs once it is signed off, English until then. */
export const shownLanguage = (code: string | null | undefined) => (code && isSignedOff(code) ? code : "en") as LanguageCode;

/** For dates. */
export const dateLocale = (code: LanguageCode) => code === "en" ? "en-GB" : `${code}-IN-u-nu-latn`;

/** Fills {name} style gaps. */
export const fillText = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (gap, key) => values[key] ?? gap);
