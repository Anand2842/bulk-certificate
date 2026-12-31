import type { IndianLanguage } from "../../supabase/functions/_shared/languages.ts";

/**
 * Suggests an Indian-script spelling for a name typed in English letters. It is only a suggestion: English spelling hides
 * long vowels and hard consonants, so the issuer must check it. Nothing may put it on a certificate by itself.
 * Names stay in the browser. No outside service sees them.
 */
const order = ["dev", "ta", "te", "kn", "ml"] as const;
/** Common names that the rules below would spell wrongly. Columns: Devanagari, Tamil, Telugu, Kannada, Malayalam. */
const common: Record<string, string> = {
  kumar: "कुमार குமார் కుమార్ ಕುಮಾರ್ കുമാർ", krishna: "कृष्ण கிருஷ்ணா కృష్ణ ಕೃಷ್ಣ കൃഷ്ണ", krishnan: "कृष्णन கிருஷ்ணன் కృష్ణన్ ಕೃಷ್ಣನ್ കൃഷ്ണൻ",
  lakshmi: "लक्ष्मी லட்சுமி లక్ష్మి ಲಕ್ಷ್ಮಿ ലക്ഷ്മി", sri: "श्री ஸ்ரீ శ్రీ ಶ್ರೀ ശ്രീ", shri: "श्री ஸ்ரீ శ్రీ ಶ್ರೀ ശ്രീ", priya: "प्रिया பிரியா ప్రియ ಪ್ರಿಯಾ പ്രിയ",
  sharma: "शर्मा சர்மா శర్మ ಶರ್ಮಾ ശർമ", singh: "सिंह சிங் సింగ్ ಸಿಂಗ್ സിംഗ്", rao: "राव ராவ் రావు ರಾವ್ റാവു", reddy: "रेड्डी ரெட்டி రెడ్డి ರೆಡ್ಡಿ റെഡ്ഡി",
  nair: "नायर நாயர் నాయర్ ನಾಯರ್ നായർ", menon: "मेनन மேனன் మీనన్ ಮೆನನ್ മേനോൻ", pillai: "पिल्लई பிள்ளை పిళ్లై ಪಿಳ್ಳೈ പിള്ള", iyer: "अय्यर ஐயர் అయ్యర్ ಅಯ್ಯರ್ അയ്യർ",
  gowda: "गौडा கவுடா గౌడ ಗೌಡ ഗൗഡ", shetty: "शेट्टी ஷெட்டி శెట్టి ಶೆಟ್ಟಿ ഷെട്ടി", naidu: "नायडू நாயுடு నాయుడు ನಾಯ್ಡು നായിഡു", raj: "राज ராஜ் రాజ్ ರಾಜ್ രാജ്",
  raja: "राजा ராஜா రాజా ರಾಜಾ രാജ", ram: "राम ராம் రామ్ ರಾಮ್ റാം", rama: "रामा ராமா రామ ರಾಮ രാമ", anil: "अनिल அனில் అనిల్ ಅನಿಲ್ അനിൽ", arun: "अरुण அருண் అరుణ్ ಅರುಣ್ അരുൺ",
  karthik: "कार्तिक கார்த்திக் కార్తీక్ ಕಾರ್ತಿಕ್ കാർത്തിക്", suresh: "सुरेश சுரேஷ் సురేష్ ಸುರೇಶ್ സുരേഷ്", ramesh: "रमेश ரமேஷ் రమేష్ ರಮೇಶ್ രമേഷ്", mahesh: "महेश மகேஷ் మహేష్ ಮಹೇಶ್ മഹേഷ്",
  ganesh: "गणेश கணேஷ் గణేష్ ಗಣೇಶ್ ഗണേഷ്", venkatesh: "वेंकटेश வெங்கடேஷ் వెంకటేష్ ವೆಂಕಟೇಶ್ വെങ്കടേഷ്", srinivas: "श्रीनिवास ஸ்ரீனிவாஸ் శ్రీనివాస్ ಶ್ರೀನಿವಾಸ್ ശ്രീനിവാസ്",
  prasad: "प्रसाद பிரசாத் ప్రసాద్ ಪ್ರಸಾದ್ പ്രസാദ്", anjali: "अंजलि அஞ்சலி అంజలి ಅಂಜಲಿ അഞ്ജലി", divya: "दिव्या திவ்யா దివ్య ದಿವ್ಯಾ ദിവ്യ", kavitha: "कविता கவிதா కవిత ಕವಿತಾ കവിത", kavita: "कविता கவிதா కవిత ಕವಿತಾ കവിത",
  meena: "मीना மீனா మీనా ಮೀನಾ മീന", sita: "सीता சீதா సీత ಸೀತಾ സീത", seetha: "सीता சீதா సీత ಸೀತಾ സീത", gita: "गीता கீதா గీత ಗೀತಾ ഗീത", geetha: "गीता கீதா గీత ಗೀತಾ ഗീത",
  devi: "देवी தேவி దేవి ದೇವಿ ദേവി", vijay: "विजय விஜய் విజయ్ ವಿಜಯ್ വിജയ്", santosh: "संतोष சந்தோஷ் సంతోష్ ಸಂತೋಷ್ സന്തോഷ്", santhosh: "संतोष சந்தோஷ் సంతోష్ ಸಂತೋಷ್ സന്തോഷ്",
  mohan: "मोहन மோகன் మోహన్ ಮೋಹನ್ മോഹൻ", sai: "साई சாய் సాయి ಸಾಯಿ സായി",
};

/** Unicode lays these scripts out alike, so one table of positions within a script's block serves all of them. */
const blocks: Record<IndianLanguage, number> = { hi: 0x900, mr: 0x900, ta: 0xb80, te: 0xc00, kn: 0xc80, ml: 0xd00 };
const consonants: Record<string, number[]> = {
  ksh: [0x15, 0x37], chh: [0x1b], kh: [0x16], gh: [0x18], ch: [0x1a], jh: [0x1d], th: [0x24], dh: [0x27], ph: [0x2b], bh: [0x2d], sh: [0x36], zh: [0x34],
  tt: [0x1f, 0x1f], dd: [0x21, 0x21], x: [0x15, 0x38], k: [0x15], c: [0x15], q: [0x15], g: [0x17], j: [0x1c], z: [0x1c], t: [0x24], d: [0x26], n: [0x28],
  p: [0x2a], f: [0x2b], b: [0x2c], m: [0x2e], y: [0x2f], r: [0x30], l: [0x32], v: [0x35], w: [0x35], s: [0x38], h: [0x39],
};
/** The letter on its own, then the sign after a consonant. */
const vowels: Record<string, [number, number]> = {
  aa: [0x06, 0x3e], ai: [0x10, 0x48], au: [0x14, 0x4c], ou: [0x14, 0x4c], ee: [0x08, 0x40], ii: [0x08, 0x40], oo: [0x0a, 0x42], uu: [0x0a, 0x42],
  a: [0x05, 0], i: [0x07, 0x3f], u: [0x09, 0x41], e: [0x0f, 0x47], o: [0x13, 0x4b],
};
const token = new RegExp(`${Object.keys(consonants).sort((a, b) => b.length - a.length).join("|")}|${Object.keys(vowels).join("|")}`, "g");
const virama = 0x4d;
const nasals = [0x28, 0x2e];
/** Tamil writes one letter where the others have a hard, soft and breathed set. */
const tamil: Record<number, number> = { 0x16: 0x15, 0x17: 0x15, 0x18: 0x15, 0x1b: 0x1a, 0x1d: 0x1c, 0x21: 0x1f, 0x26: 0x24, 0x27: 0x24, 0x2b: 0x2a, 0x2c: 0x2a, 0x2d: 0x2a, 0x36: 0x37 };
const chillu: Record<number, number> = { 0x28: 0x7b, 0x30: 0x7c, 0x32: 0x7d };

function word(value: string, lang: IndianLanguage) {
  const column = order.indexOf(lang === "hi" || lang === "mr" ? "dev" : lang);
  const known = common[value];
  if (known) return known.split(" ")[column];
  const north = column === 0;
  const parts = (value.replace(/y$/, "i").match(token) ?? []).flatMap((part): ({ vowel: string } | { consonant: number })[] =>
    vowels[part] ? [{ vowel: part }] : consonants[part].map((consonant) => ({
      consonant: lang === "ta" ? tamil[consonant] ?? consonant : consonant === 0x34 && lang !== "ml" ? 0x33 : consonant,
    })));
  const letters: number[] = [];
  parts.forEach((part, index) => {
    const next = parts[index + 1];
    const previous = parts[index - 1];
    if ("vowel" in part) {
      let [letter, sign] = vowels[part.vowel];
      if (!next && part.vowel === "a" && lang !== "te" && lang !== "ml") sign = 0x3e;
      if (!next && part.vowel === "i" && north) sign = 0x40;
      const after = parts[index + 2];
      if (!north && (part.vowel === "e" || part.vowel === "o") && next && "consonant" in next && after && "consonant" in after) { letter--; sign--; } // Reddy, Venkat: short
      if (previous && "consonant" in previous) { if (sign) letters.push(sign); } else letters.push(letter);
      return;
    }
    const following = next && "consonant" in next ? next.consonant : null;
    if (following !== null && nasals.includes(part.consonant) && following >= 0x15 && following <= 0x2d && !nasals.includes(following)) {
      if (lang !== "ta" && lang !== "ml") letters.push(0x02);
      else letters.push(following >= 0x2a ? 0x2e : following >= 0x24 ? 0x28 : following >= 0x1f ? 0x23 : following >= 0x1a ? 0x1e : 0x19, virama);
      return;
    }
    if (!next && lang === "ml" && part.consonant === 0x2e) { letters.push(0x02); return; }
    if (!next && lang === "ml" && chillu[part.consonant]) { letters.push(chillu[part.consonant]); return; }
    // Inside a South Indian name, "sh" is usually the harder letter: Anusha, Santosh. Kannada ends a name with the soft one.
    if (part.consonant === 0x36 && !north && previous && (next || lang !== "kn")) letters.push(0x37);
    else letters.push(lang === "ta" && part.consonant === 0x28 && previous ? 0x29 : part.consonant);
    if (following !== null || (!next && !north)) letters.push(virama);
  });
  return String.fromCodePoint(...letters.map((letter) => blocks[lang] + letter));
}

/** Initials such as "K." stay as typed. Returns "" when there is nothing to suggest. */
export function suggestName(name: string, lang: IndianLanguage) {
  if (!/[a-z]{2}/i.test(name)) return "";
  return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[a-z]{2,}(?!\.)/gi, (part) => word(part.toLowerCase(), lang));
}
