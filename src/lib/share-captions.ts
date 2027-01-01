import { fillText, languages, shownLanguage, type LanguageCode } from "../../supabase/functions/_shared/languages.ts";

/** `caption` is what a recipient starts from. `from` and `scan` are printed on the picture. {title} is the certificate's name and {issuer} who gave it. */
type ShareText = Record<"caption" | "from" | "scan", string>;

const written: Record<LanguageCode, ShareText> = {
  en: { caption: "I received {title} from {issuer}.", from: "From {issuer}", scan: "Scan to verify" },
  hi: { caption: "मुझे {issuer} से यह प्रमाणपत्र मिला: {title}।", from: "{issuer} की ओर से", scan: "सत्यापित करने के लिए स्कैन करें" },
  mr: { caption: "मला {issuer} यांच्याकडून हे प्रमाणपत्र मिळाले: {title}.", from: "{issuer} यांच्याकडून", scan: "पडताळण्यासाठी स्कॅन करा" },
  ta: { caption: "நான் பெற்ற சான்றிதழ்: {title}. வழங்கிய நிறுவனம்: {issuer}.", from: "வழங்கியது: {issuer}", scan: "சரிபார்க்க ஸ்கேன் செய்யவும்" },
  te: { caption: "నేను అందుకున్న సర్టిఫికెట్: {title}. జారీ చేసిన సంస్థ: {issuer}.", from: "జారీ చేసినది: {issuer}", scan: "ధ్రువీకరించడానికి స్కాన్ చేయండి" },
  kn: { caption: "ನಾನು ಪಡೆದ ಪ್ರಮಾಣಪತ್ರ: {title}. ನೀಡಿದ ಸಂಸ್ಥೆ: {issuer}.", from: "ನೀಡಿದ್ದು: {issuer}", scan: "ಪರಿಶೀಲಿಸಲು ಸ್ಕ್ಯಾನ್ ಮಾಡಿ" },
  ml: { caption: "എനിക്ക് ലഭിച്ച സർട്ടിഫിക്കറ്റ്: {title}. നൽകിയ സ്ഥാപനം: {issuer}.", from: "നൽകിയത്: {issuer}", scan: "പരിശോധിക്കാൻ സ്കാൻ ചെയ്യുക" },
  bn: { caption: "আমি {issuer} থেকে এই সার্টিফিকেট পেয়েছি: {title}।", from: "{issuer}-এর পক্ষ থেকে", scan: "যাচাই করতে স্ক্যান করুন" },
  bho: { caption: "हमरा {issuer} से ई प्रमाणपत्र मिलल बा: {title}।", from: "{issuer} के ओर से", scan: "जाँच करे खातिर स्कैन करीं" },
};

/** English for a language Qertiva does not have. Offer only signed-off languages. */
export const shareText = (lang: string): ShareText => written[lang as LanguageCode] ?? written.en;

/** The captions a recipient can start from, the best one first: the institute's own words, the certificate's language, then English. They can change every word. */
export function shareCaptions({ title, issuer, language, own }: { title: string; issuer: string; language?: string | null; own?: string | null }) {
  const shown = shownLanguage(language);
  return [
    ...(own?.trim() ? [{ label: `Words from ${issuer}`, language: undefined, text: fillText(own.trim(), { certificate: title, issuer }) }] : []),
    ...[...new Set<LanguageCode>([shown, "en"])].map((code) => ({
      label: languages.find((known) => known.code === code)!.nativeName, language: code, text: fillText(shareText(code).caption, { title, issuer }),
    })),
  ];
}
