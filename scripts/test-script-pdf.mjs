// Prints hard names in all eight Indian languages into real certificate PDFs and compares every printed line with a second opinion:
// HarfBuzz draws lines in one script, and plain browser text draws lines that mix in English. Broken spellings must fail the same check.
// Usage: node scripts/test-script-pdf.mjs [folder for the PDFs]   (needs Google Chrome, hb-view, pdfimages and python3 with fonttools)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { createCertificateWorkerRenderer } from "./certificate-worker-browser.mjs";

const root = new URL("../", import.meta.url).pathname;
const sets = JSON.parse(await readFile(join(root, "scripts/language-names.json"), "utf8"));
const fifty = ({ given, family, long, mixed }) => [...family.flatMap((last) => given.map((first) => `${first} ${last}`)), ...long, ...mixed];
/** The names of each language that uses the script, then the hard cases. `broken` is a correct word and a wrong way to print it.
 * Broken words score under `passMark`. Malayalam's is lower: its thin round strokes print a little heavier in small text, and its broken words score under 0.5. */
const scripts = {
  devanagari: { range: "\\u0900-\\u097f", languages: { Hindi: "hi", Marathi: "mr", Bhojpuri: "bho" }, hard: {
    conjuncts: ["क्षत्रिय ज्ञानेश्वर", "प्रह्लाद आह्लाद", "विठ्ठल भट्टाचार्य", "उज्ज्वल निश्चल", "द्विवेदी विद्या पद्मा", "अद्भुत सिद्धार्थ", "शास्त्री धृतराष्ट्र", "ज्योत्स्ना सान्त्वना",
      "वाङ्मय गङ्गा", "दत्तात्रय रेड्डी", "कुऱ्हाडे गोऱ्हे", "वऱ्हाडे कऱ्हाडकर", "त्र्यंबक म्हात्रे", "कोल्हे सह्याद्री", "लक्ष्म्या पाण्ड्या", "श्रद्धा शुद्धोदन"],
    matras: ["का कि की कु कू कृ", "के कै को कौ कं कँ", "कॅ कॉ कः", "रुचि रूपाली वरुण", "कीर्ति मूर्ति कृष्णमूर्ति", "सिद्धि चिन्मयी निर्मिती", "हृदय हृषीकेश ऋतुजा", "निर्मळा साळुंखे कांबळे", "ॲड नंदिनी", "फ़ैज़ान ज़ुबैर क़ुरैशी"],
    long: ["कुमारी प्रज्ञाश्री वसुधा चन्द्रप्रभा राजराजेश्वरी सूर्यप्रतापसिंह चित्रलेखा जयप्रकाश", "श्रीमती अन्नपूर्णेश्वरी लक्ष्मीनारायण कृष्णमूर्ति त्रिपाठी चतुर्वेदी श्रीवास्तव", "राजराजेश्वरीसूर्यप्रतापसिंहचौहान"],
    mixed: ["Dr. A. P. J. अब्दुल कलाम", "विठ्ठल (Vitthal) कुऱ्हाडे", "नेहा Sharma-वर्मा", "ॲड. प्रज्ञा K. देशपांडे", "बैच 12 प्रमाणपत्र", "१२ जनवरी २०२७", "John प्रभाकर Kumar श्रीवास्तव"],
  }, broken: { "प्रज्ञा": "प्रज्‌ञा", "विठ्ठल": "विठ्‌ठल", "कुऱ्हाडे": "कुर्हाडे", "हिन्दी": "हनि्दी", "रीना": "रिना", "लक्ष्मी": "लक्मी",
    "अन्नपूर्णेश्वरी महालक्ष्मी देवी": "अन्नपूर्णेश्वरी महालक्‌ष्मी देवी", "विश्वंभर पुरुषोत्तम ब्रह्मे": "विश्वंभर पुरुषोत्‌तम ब्रह्मे" } },
  tamil: { range: "\\u0b80-\\u0bff", languages: { Tamil: "ta" }, hard: {
    conjuncts: ["லக்ஷ்மி நாராயணன்", "ஸ்ரீனிவாசன் ஸ்ரீதர்", "கிருஷ்ணமூர்த்தி", "புஷ்பவல்லி ரமேஷ்", "ஹரிஹரன் ஜெயஸ்ரீ"],
    signs: ["கா கி கீ கு கூ", "கெ கே கை கொ கோ கௌ", "டி டீ டு டூ", "மு மூ று றூ ணு ணூ", "சௌந்தர்யா பொன்னையா"],
  }, broken: { "லக்ஷ்மி": "லக்‌ஷ்மி", "கார்த்திக்": "கர்த்திக்", "கோபால்": "கேபால்", "பொன்னி": "பெனா்னி" } },
  telugu: { range: "\\u0c00-\\u0c7f", languages: { Telugu: "te" }, hard: {
    conjuncts: ["లక్ష్మీ నారాయణ", "ప్రజ్ఞ శ్రీనివాస్", "కృష్ణమూర్తి", "విష్ణువర్ధన్ రెడ్డి", "జ్యోత్స్న", "సత్యనారాయణ స్వామి", "బ్రహ్మానందం"],
    signs: ["కా కి కీ కు కూ కృ", "కె కే కై కొ కో కౌ కం", "మౌనిక సౌజన్య", "ఘోష్ ఝాన్సీ"],
  }, broken: { "లక్ష్మి": "లక్‌ష్మి", "ప్రజ్ఞ": "ప్రజ్‌ఞ", "కృష్ణ": "కృష్‌ణ", "రామారావు": "రమరావు" } },
  kannada: { range: "\\u0c80-\\u0cff", languages: { Kannada: "kn" }, hard: {
    conjuncts: ["ಲಕ್ಷ್ಮೀ ನಾರಾಯಣ", "ಪ್ರಜ್ಞಾ ಶ್ರೀನಿವಾಸ", "ಕೃಷ್ಣಮೂರ್ತಿ", "ವಿಷ್ಣುವರ್ಧನ ರೆಡ್ಡಿ", "ಜ್ಯೋತ್ಸ್ನಾ", "ಸರ್ವಜ್ಞ ಕರ್ನಾಟಕ", "ಬ್ರಹ್ಮಾನಂದ"],
    signs: ["ಕಾ ಕಿ ಕೀ ಕು ಕೂ ಕೃ", "ಕೆ ಕೇ ಕೈ ಕೊ ಕೋ ಕೌ ಕಂ", "ಮೌನಿಕಾ ಸೌಜನ್ಯ", "ಘೋಷ್ ಝಾನ್ಸಿ"],
  }, broken: { "ಲಕ್ಷ್ಮಿ": "ಲಕ್‌ಷ್ಮಿ", "ಪ್ರಜ್ಞಾ": "ಪ್ರಜ್‌ಞಾ", "ಕೃಷ್ಣ": "ಕೃಷ್‌ಣ", "ರಾಮರಾವ್": "ರಮರವ್" } },
  malayalam: { passMark: 0.7, range: "\\u0d00-\\u0d7f", languages: { Malayalam: "ml" }, hard: {
    conjuncts: ["ലക്ഷ്മി നാരായണൻ", "പ്രജ്ഞ ശ്രീനിവാസൻ", "കൃഷ്ണൻകുട്ടി", "പത്മനാഭൻ നമ്പ്യാർ", "ജ്യോത്സ്ന", "ഉണ്ണിക്കൃഷ്ണൻ", "അച്ചൻ തങ്കപ്പൻ"],
    signs: ["കാ കി കീ കു കൂ കൃ", "കെ കേ കൈ കൊ കോ കൗ കം", "അനിൽ അവൾ അവൻ അവർ", "മോഹനൻ സൗമ്യ"],
  }, broken: { "ലക്ഷ്മി": "ലക്‌ഷ്മി", "പ്രജ്ഞ": "പ്രജ്‌ഞ", "സന്തോഷ്": "സനതോഷ്", "മോഹനൻ": "മേഹനൻ" } },
  bengali: { range: "\\u0980-\\u09ff", languages: { Bengali: "bn" }, hard: {
    conjuncts: ["লক্ষ্মী নারায়ণ", "প্রজ্ঞা শ্রীনিবাস", "কৃষ্ণেন্দু ভট্টাচার্য", "জ্যোৎস্না বন্দ্যোপাধ্যায়", "অর্পিতা চট্টোপাধ্যায়", "বিষ্ণুপ্রিয়া গঙ্গোপাধ্যায়", "উজ্জ্বল চক্রবর্তী", "ব্রহ্মানন্দ"],
    signs: ["কা কি কী কু কূ কৃ", "কে কৈ কো কৌ কং কঁ", "শুভ্রা রুমা রূপা হুমায়ুন", "সৌমিত্র মৌসুমী"],
  }, broken: { "লক্ষ্মী": "লক্‌ষ্মী", "প্রজ্ঞা": "প্রজ্‌ঞা", "কৃষ্ণ": "কৃষ্‌ণ", "সৌমিত্র": "সেমিত্র" } },
};

const work = await mkdtemp(join(tmpdir(), "scripts-"));
const font = (script) => join(work, `${script}.ttf`);
for (const script of Object.keys(scripts)) {
  execFileSync("python3", ["-c", "import sys\nfrom fontTools.ttLib import TTFont\nf=TTFont(sys.argv[1]);f.flavor=None;f.save(sys.argv[2])", join(root, `src/assets/noto-sans-${script}.woff2`), font(script)]);
}
const keep = process.argv[2];
if (keep) await mkdir(keep, { recursive: true });

// The name and course fields of the built-in designs, on a plain page.
const field = (fieldKey, yPosition, fontSize, fontWeight, maxLines) => ({
  fieldKey, label: fieldKey, xPosition: 50, yPosition, fontSize, fontWeight, fontColor: "#000000", textAlign: "center", verticalAlign: "middle",
  maxWidth: 606, fitMode: "shrink_wrap", minFontSize: 8, maxLines,
});
const config = { width: 842, height: 595, organizationName: "x", templateName: "x", fields: [field("recipient_name", 40, 42, "bold", 2), field("course", 70, 22, "normal", 1)],
  displayToggles: { showQrCode: false, showCertificateId: false, showOrgName: false } };

const channel = process.env.CERTIFICATE_TEST_BROWSER_CHANNEL ?? "chrome";
const worker = await createCertificateWorkerRenderer({ channel });
const browser = await chromium.launch({ channel });
const page = await browser.newPage({ viewport: { width: 2400, height: 600 } });
const faces = await Promise.all(Object.keys(scripts).map(async (script) => `@font-face{font-family:${script};src:url(data:font/ttf;base64,${await readFile(font(script), "base64")});font-weight:100 900}`));
await page.setContent(`<style>${faces.join("")}
  body{margin:0;background:#fff}#line{display:inline-block;padding:40px;white-space:pre;color:#000}</style><span id="line"></span>`);

const dataUrl = (bytes) => `data:image/png;base64,${bytes.toString("base64")}`;
/** How alike two drawings are, from 0 to 1: both cut to their ink, drawn at the printed size and compared point by point. */
const alike = (printed, reference) => page.evaluate(async ([printed, reference]) => {
  const ink = async (source) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let [left, top, right, bottom] = [canvas.width, canvas.height, 0, 0];
    for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) if (data[(y * canvas.width + x) * 4] < 128) {
      left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
    }
    return { canvas, left, top, width: right - left, height: bottom - top };
  };
  const pictures = [await ink(printed), await ink(reference)];
  const [a, b] = pictures;
  if (a.width <= 0 || b.width <= 0) return 0;
  const { width, height } = a;
  const [one, two] = pictures.map(({ canvas, left, top, width: w, height: h }) => {
    const target = new OffscreenCanvas(width, height).getContext("2d");
    target.imageSmoothingQuality = "high";
    target.drawImage(canvas, left, top, w, h, 0, 0, width, height);
    return target.getImageData(0, 0, width, height).data;
  });
  let shared = 0, either = 0;
  for (let index = 0; index < one.length; index += 4) {
    const [p, q] = [255 - one[index], 255 - two[index]];
    shared += Math.min(p, q); either += Math.max(p, q);
  }
  const shape = (a.width / a.height) / (b.width / b.height);
  return shared / either * Math.min(shape, 1 / shape);
}, [dataUrl(printed), dataUrl(reference)]);

async function reference(text, weight, script) {
  const { range } = scripts[script];
  if (new RegExp(`^[${range} ]+$`).test(text)) return execFileSync("hb-view", [font(script), text, "--font-size=126", `--variations=wght=${weight}`, "--output-format=png", "--margin=20"], { maxBuffer: 1e8 });
  await page.evaluate(([text, weight, script, range]) => {
    const line = document.getElementById("line");
    line.style.font = `${weight} 126px Arial`;
    line.replaceChildren(...text.split(new RegExp(`([${range}][${range} ]*)`)).filter(Boolean).map((part) => {
      const span = document.createElement("span");
      span.textContent = part;
      if (new RegExp(`[${range}]`).test(part)) span.style.fontFamily = script;
      return span;
    }));
    return document.fonts.ready;
  }, [text, weight, script, range]);
  await page.setViewportSize({ width: Math.ceil(await page.evaluate(() => document.getElementById("line").offsetWidth)) + 10, height: 600 });
  return page.locator("#line").screenshot();
}

/** The printed lines, top to bottom. Each is one picture with its own transparency. */
async function printedLines(pdf, name) {
  const folder = await mkdtemp(join(work, "pdf-"));
  const file = join(folder, "certificate.pdf");
  await writeFile(file, pdf);
  if (keep) await writeFile(join(keep, `${name}.pdf`), pdf);
  execFileSync("pdfimages", ["-png", file, join(folder, "line")]);
  const files = (await readdir(folder)).filter((entry) => entry.endsWith(".png")).sort();
  const masks = files.filter((_, index) => index % 2); // pdfimages writes the colour, then the transparency: white ink on black
  return Promise.all(masks.map(async (entry) => {
    const source = dataUrl(await readFile(join(folder, entry)));
    return Buffer.from(await page.evaluate(async (source) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [image.width, image.height];
      const context = canvas.getContext("2d");
      context.filter = "invert(1)";
      context.drawImage(image, 0, 0);
      return canvas.toDataURL("image/png").split(",")[1];
    }, source), "base64");
  }));
}

/** Every way to put a name on that many lines without cutting a word. */
function* splits(words, lines) {
  if (lines === 1) yield [words.join(" ")];
  else for (let cut = 1; cut <= words.length - lines + 1; cut++) for (const rest of splits(words.slice(cut), lines - 1)) yield [words.slice(0, cut).join(" "), ...rest];
}

const failures = [];
const pdfPage = await worker.open({ signal: AbortSignal.timeout(3_600_000) });
try {
  await pdfPage.prepare(config, "https://example.test");
  let number = 0;
  for (const [script, { languages, hard, broken, passMark = 0.75 }] of Object.entries(scripts)) {
    const cases = { ...Object.fromEntries(Object.entries(languages).map(([name, code]) => [`${name} names`, fifty(sets[code])])), ...hard };
    for (const [group, names] of Object.entries(cases)) {
      let lowest = 1, count = 0, twoLines = 0;
      for (const name of names) {
        const pdf = await pdfPage.render({ recipientName: name, recipientData: { course: name }, serialNumber: "x", verificationToken: "x" });
        const printed = await printedLines(pdf, `${String(++number).padStart(3, "0")}`);
        const title = printed.slice(0, -1);
        if (title.length > 1) twoLines++;
        let best = [0];
        for (const lines of splits(name.split(" "), title.length)) {
          const scores = [];
          for (const [index, line] of lines.entries()) scores.push(await alike(title[index], await reference(line, 700, script)));
          if (Math.min(...scores) > Math.min(...best)) best = scores;
        }
        const scores = [...best, await alike(printed.at(-1), await reference(name, 400, script))];
        count += scores.length;
        lowest = Math.min(lowest, ...scores);
        if (Math.min(...scores) < passMark) failures.push(`${script} ${group}: ${name} (${scores.map((score) => score.toFixed(3)).join(", ")})`);
      }
      console.log(`${script} ${group}: ${names.length} names, ${count} printed lines, ${twoLines} on two lines, lowest match ${lowest.toFixed(3)}`);
    }

    // The check has to notice broken text: a split conjunct, a sign out of place, a missing sign.
    for (const [right, wrong] of Object.entries(broken)) {
      const lines = await printedLines(await pdfPage.render({ recipientName: wrong, recipientData: { course: wrong }, serialNumber: "x", verificationToken: "x" }), `control-${right}`);
      const scores = [await alike(lines[0], await reference(right, 700, script)), await alike(lines[1], await reference(right, 400, script))];
      console.log(`${script} control ${right}, printed wrongly: ${scores.map((score) => score.toFixed(3)).join(", ")}`);
      if (Math.max(...scores) >= passMark) failures.push(`${script} control ${right}: a wrong spelling passed`);
    }
  }
} finally {
  await pdfPage.close();
  await Promise.race([Promise.all([browser.close(), worker.close()]), new Promise((done) => setTimeout(done, 5000))]);
  await rm(work, { recursive: true, force: true });
}
assert.deepEqual(failures, []);
console.log("Passed");
process.exit(0); // Closing Chrome can wait forever on a font connection.
