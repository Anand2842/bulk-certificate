import type { IndianLanguage } from "../../supabase/functions/_shared/languages.ts";

/**
 * Suggests an Indian-script spelling for a name typed in English letters. It is only a suggestion: English spelling hides
 * long vowels and hard consonants, so the issuer must check it. Nothing may put it on a certificate by itself.
 * Names stay in the browser. No outside service sees them.
 */
const order = ["dev", "ta", "te", "kn", "ml", "bn"] as const;
/** Common names that the rules below would spell wrongly. Columns: Devanagari, Tamil, Telugu, Kannada, Malayalam, Bengali. */
const common: Record<string, string> = {
  kumar: "कुमार குமார் కుమార్ ಕುಮಾರ್ കുമാർ কুমার", krishna: "कृष्ण கிருஷ்ணா కృష్ణ ಕೃಷ್ಣ കൃഷ്ണ কৃষ্ণ", krishnan: "कृष्णन கிருஷ்ணன் కృష్ణన్ ಕೃಷ್ಣನ್ കൃഷ്ണൻ কৃষ্ণন",
  lakshmi: "लक्ष्मी லட்சுமி లక్ష్మి ಲಕ್ಷ್ಮಿ ലക്ഷ്മി লক্ষ্মী", sri: "श्री ஸ்ரீ శ్రీ ಶ್ರೀ ശ്രീ শ্রী", shri: "श्री ஸ்ரீ శ్రీ ಶ್ರೀ ശ്രീ শ্রী", priya: "प्रिया பிரியா ప్రియ ಪ್ರಿಯಾ പ്രിയ প্রিয়া",
  sharma: "शर्मा சர்மா శర్మ ಶರ್ಮಾ ശർമ শর্মা", singh: "सिंह சிங் సింగ్ ಸಿಂಗ್ സിംഗ് সিং", rao: "राव ராவ் రావు ರಾವ್ റാവു রাও", reddy: "रेड्डी ரெட்டி రెడ్డి ರೆಡ್ಡಿ റെഡ്ഡി রেড্ডি",
  nair: "नायर நாயர் నాయర్ ನಾಯರ್ നായർ নায়ার", menon: "मेनन மேனன் మీనన్ ಮೆನನ್ മേനോൻ মেনন", pillai: "पिल्लई பிள்ளை పిళ్లై ಪಿಳ್ಳೈ പിള്ള পিল্লাই", iyer: "अय्यर ஐயர் అయ్యర్ ಅಯ್ಯರ್ അയ്യർ আইয়ার",
  gowda: "गौडा கவுடா గౌడ ಗೌಡ ഗൗഡ গৌড়া", shetty: "शेट्टी ஷெட்டி శెట్టి ಶೆಟ್ಟಿ ഷെട്ടി শেট্টি", naidu: "नायडू நாயுடு నాయుడు ನಾಯ್ಡು നായിഡു নাইডু", raj: "राज ராஜ் రాజ్ ರಾಜ್ രാജ് রাজ",
  raja: "राजा ராஜா రాజా ರಾಜಾ രാജ রাজা", ram: "राम ராம் రామ్ ರಾಮ್ റാം রাম", rama: "रामा ராமா రామ ರಾಮ രാമ রমা", anil: "अनिल அனில் అనిల్ ಅನಿಲ್ അനിൽ অনিল", arun: "अरुण அருண் అరుణ్ ಅರುಣ್ അരുൺ অরুণ",
  karthik: "कार्तिक கார்த்திக் కార్తీక్ ಕಾರ್ತಿಕ್ കാർത്തിക് কার্তিক", suresh: "सुरेश சுரேஷ் సురేష్ ಸುರೇಶ್ സുരേഷ് সুরেশ", ramesh: "रमेश ரமேஷ் రమేష్ ರಮೇಶ್ രമേഷ് রমেশ", mahesh: "महेश மகேஷ் మహేష్ ಮಹೇಶ್ മഹേഷ് মহেশ",
  ganesh: "गणेश கணேஷ் గణేష్ ಗಣೇಶ್ ഗണേഷ് গণেশ", venkatesh: "वेंकटेश வெங்கடேஷ் వెంకటేష్ ವೆಂಕಟೇಶ್ വെങ്കടേഷ് ভেঙ্কটেশ", srinivas: "श्रीनिवास ஸ்ரீனிவாஸ் శ్రీనివాస్ ಶ್ರೀನಿವಾಸ್ ശ്രീനിവാസ് শ্রীনিবাস",
  prasad: "प्रसाद பிரசாத் ప్రసాద్ ಪ್ರಸಾದ್ പ്രസാദ് প্রসাদ", anjali: "अंजलि அஞ்சலி అంజలి ಅಂಜಲಿ അഞ്ജലി অঞ্জলি", divya: "दिव्या திவ்யா దివ్య ದಿವ್ಯಾ ദിവ്യ দিব্যা", kavitha: "कविता கவிதா కవిత ಕವಿತಾ കവിത কবিতা", kavita: "कविता கவிதா కవిత ಕವಿತಾ കവിത কবিতা",
  meena: "मीना மீனா మీనా ಮೀನಾ മീന মীনা", sita: "सीता சீதா సీత ಸೀತಾ സീത সীতা", seetha: "सीता சீதா సీత ಸೀತಾ സീത সীতা", gita: "गीता கீதா గీత ಗೀತಾ ഗീത গীতা", geetha: "गीता கீதா గీత ಗೀತಾ ഗീത গীতা",
  devi: "देवी தேவி దేవి ದೇವಿ ദേവി দেবী", vijay: "विजय விஜய் విజయ్ ವಿಜಯ್ വിജയ് বিজয়", santosh: "संतोष சந்தோஷ் సంతోష్ ಸಂತೋಷ್ സന്തോഷ് সন্তোষ", santhosh: "संतोष சந்தோஷ் సంతోష్ ಸಂತೋಷ್ സന്തോഷ് সন্তোষ",
  mohan: "मोहन மோகன் మోహన్ ಮೋಹನ್ മോഹൻ মোহন", sai: "साई சாய் సాయి ಸಾಯಿ സായി সাই",
  ravi: "रवि ரவி రవి ರವಿ രവി রবি", das: "दास தாஸ் దాస్ ದಾಸ್ ദാസ് দাস", roy: "रॉय ராய் రాయ్ ರಾಯ್ റോയ് রায়", sen: "सेन சென் సేన్ ಸೇನ್ സെൻ সেন", ghosh: "घोष கோஷ் ఘోష్ ಘೋಷ್ ഘോഷ് ঘোষ",
  banerjee: "बनर्जी பானர்ஜி బెనర్జీ ಬ್ಯಾನರ್ಜಿ ബാനർജി ব্যানার্জি", mukherjee: "मुखर्जी முகர்ஜி ముఖర్జీ ಮುಖರ್ಜಿ മുഖർജി মুখার্জি", chatterjee: "चटर्जी சட்டர்ஜி ఛటర్జీ ಚಟರ್ಜಿ ചാറ്റർജി চ্যাটার্জি",
  yadav: "यादव யாதவ் యాదవ్ ಯಾದವ್ യാദവ് যাদব", pandey: "पांडेय பாண்டே పాండే ಪಾಂಡೆ പാണ്ഡെ পাণ্ডে", mishra: "मिश्रा மிஸ்ரா మిశ్రా ಮಿಶ್ರಾ മിശ്ര মিশ্র", tiwari: "तिवारी திவாரி తివారీ ತಿವಾರಿ തിവാരി তিওয়ারি", verma: "वर्मा வர்மா వర్మ ವರ್ಮಾ വർമ বর্মা",
};

/** For the native speaker who checks these spellings. */
export const commonNames = Object.keys(common);

/** Unicode lays these scripts out alike, so one table of positions within a script's block serves all of them. */
const blocks: Record<IndianLanguage, number> = { hi: 0x900, mr: 0x900, ta: 0xb80, te: 0xc00, kn: 0xc80, ml: 0xd00, bn: 0x980, bho: 0x900 };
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
/** Bengali has no letter for v or w and writes b. It has one l, and one short and long e and o. */
const bengali: Record<number, number> = { 0x34: 0x32, 0x35: 0x2c };
const chillu: Record<number, number> = { 0x28: 0x7b, 0x30: 0x7c, 0x32: 0x7d };

function word(value: string, lang: IndianLanguage) {
  const column = order.indexOf(blocks[lang] === blocks.hi ? "dev" : lang as "ta");
  const known = common[value];
  if (known) return known.split(" ")[column];
  const north = column === 0;
  const bare = north || lang === "bn"; // a last consonant carries no mark, and there is no short e or o
  const parts = (value.replace(/y$/, "i").match(token) ?? []).flatMap((part): ({ vowel: string } | { consonant: number })[] =>
    vowels[part] ? [{ vowel: part }] : consonants[part].map((consonant) => ({
      consonant: lang === "ta" ? tamil[consonant] ?? consonant : lang === "bn" ? bengali[consonant] ?? consonant : consonant === 0x34 && lang !== "ml" ? 0x33 : consonant,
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
      if (!bare && (part.vowel === "e" || part.vowel === "o") && next && "consonant" in next && after && "consonant" in after) { letter--; sign--; } // Reddy, Venkat: short
      if (previous && "consonant" in previous) { if (sign) letters.push(sign); } else letters.push(letter);
      return;
    }
    const following = next && "consonant" in next ? next.consonant : null;
    if (following !== null && nasals.includes(part.consonant) && following >= 0x15 && following <= 0x2d && !nasals.includes(following)) {
      if (lang !== "ta" && lang !== "ml" && lang !== "bn") letters.push(0x02);
      else letters.push(following >= 0x2a ? 0x2e : following >= 0x24 ? 0x28 : following >= 0x1f ? 0x23 : following >= 0x1a ? 0x1e : 0x19, virama);
      return;
    }
    if (!next && lang === "ml" && part.consonant === 0x2e) { letters.push(0x02); return; }
    if (!next && lang === "ml" && chillu[part.consonant]) { letters.push(chillu[part.consonant]); return; }
    // Inside a South Indian name, "sh" is usually the harder letter: Anusha, Santosh. Kannada ends a name with the soft one.
    if (part.consonant === 0x36 && !bare && previous && (next || lang !== "kn")) letters.push(0x37);
    else if (lang === "bn" && part.consonant === 0x2f && previous && "vowel" in previous) letters.push(0x2f, 0x3c); // Vijay, Maya
    else letters.push(lang === "ta" && part.consonant === 0x28 && previous ? 0x29 : part.consonant);
    if (following !== null || (!next && !bare)) letters.push(virama);
  });
  return String.fromCodePoint(...letters.map((letter) => blocks[lang] + letter));
}

/** Initials such as "K." stay as typed. Returns "" when there is nothing to suggest. */
export function suggestName(name: string, lang: IndianLanguage) {
  if (!/[a-z]{2}/i.test(name)) return "";
  return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[a-z]{2,}(?!\.)/gi, (part) => word(part.toLowerCase(), lang));
}
