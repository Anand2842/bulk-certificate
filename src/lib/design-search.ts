import type { CertificateDesign } from "./certificate-designs";

/** What a template can be for. Each list starts with the label's name; the rest are other ways people type it. */
export const occasions = {
  fdp: ["faculty development programme", "fdp", "faculty development program", "faculty development", "faculty training", "sankay vikas karyakram", "संकाय विकास कार्यक्रम"],
  convocation: ["convocation", "convocation ceremony", "convocation day", "graduation", "graduation ceremony", "graduation day", "dikshant", "deekshant", "dikshant samaroh", "deekshant samaroh", "दीक्षांत", "दीक्षांत समारोह"],
  "sports-day": ["sports day", "sports", "sport", "sports meet", "annual sports", "annual sports day", "annual sports meet", "athletics", "athletic meet", "khel diwas", "khel divas", "khel kud", "खेल दिवस", "खेलकूद", "खेल कूद", "क्रीडा दिन"],
  "cultural-fest": ["cultural fest", "cultural festival", "cultural", "culturals", "cultural event", "cultural programme", "cultural program", "arts festival", "arts fest", "college fest", "youth festival", "sanskritik karyakram", "sanskritik utsav", "सांस्कृतिक उत्सव", "सांस्कृतिक कार्यक्रम"],
  seminar: ["seminar", "seminars", "symposium", "conference", "sangoshthi", "संगोष्ठी", "सेमिनार"],
  webinar: ["webinar", "webinars", "online seminar", "online session", "वेबिनार"],
  workshop: ["workshop", "workshops", "karyashala", "कार्यशाला"],
  hackathon: ["hackathon", "hackathons", "hackthon", "codeathon", "coding competition", "हैकाथॉन"],
  "annual-day": ["annual day", "annual function", "school day", "college day", "varshikotsav", "varshik utsav", "वार्षिकोत्सव", "वार्षिक उत्सव", "वार्षिक दिवस"],
  "placement-training": ["placement training", "campus placement training", "campus recruitment training", "crt", "employability training", "pre placement training"],
  "volunteer-drive": ["volunteer drive", "volunteer", "volunteers", "volunteering", "nss camp", "community service", "blood donation camp", "blood donation", "swayamsevak", "स्वयंसेवक"],
  "course-end": ["course end", "end of course", "course completion", "course"],
  "staff-awards": ["staff awards", "staff award", "staff", "employee awards", "employee award", "employee recognition"],
};

export const purposes = {
  participation: ["participation", "participant", "participated", "taking part", "sahbhagita", "sahabhagita", "सहभागिता", "सहभाग"],
  completion: ["completion", "completed", "completing", "samapan", "समापन"],
  achievement: ["achievement", "achiever", "uplabdhi", "उपलब्धि"],
  appreciation: ["appreciation", "thank you", "thanks", "gratitude", "prashansa", "प्रशंसा", "आभार"],
  service: ["service", "seva", "सेवा"],
  internship: ["internship", "intern", "interns", "traineeship", "इंटर्नशिप"],
  training: ["training", "trainee", "prashikshan", "प्रशिक्षण"],
  attendance: ["attendance", "attended", "attendee", "upasthiti", "उपस्थिति"],
};

/** Not a purpose of its own: a ranked award also has to say the place. */
const position = ["position", "winner", "winners", "runner up", "runners up", "runnerup", "first place", "second place", "third place", "first prize", "second prize", "third prize", "1st place", "2nd place", "3rd place", "1st prize", "2nd prize", "3rd prize", "vijeta", "विजेता", "उपविजेता"];

export type OccasionId = keyof typeof occasions;
export type PurposeId = keyof typeof purposes;
type LabelId = OccasionId | PurposeId | "position";

const names: Record<LabelId, string[]> = { ...occasions, ...purposes, position };

/** Any event someone can take part in. */
const anyEvent: LabelId[] = ["fdp", "convocation", "sports-day", "cultural-fest", "seminar", "webinar", "workshop", "hackathon", "annual-day", "placement-training", "volunteer-drive"];
const course: LabelId[] = ["completion", "course-end"];
const trained: LabelId[] = ["training", "completion", "course-end"];

/**
 * Labels for each design. The wording is printed in the artwork, so a label is only right when that wording is true for it:
 * "for winning" is never a participation certificate, and no design here is a degree.
 */
export const designLabels: Record<string, LabelId[]> = {
  signal: course, heritage: course, midnight: course, swiss: course, verdant: course, royal: course,
  completion: [...course, "fdp", "placement-training"],
  participation: ["participation", "attendance", ...anyEvent],
  appreciation: ["appreciation", "staff-awards", ...anyEvent],
  "training-completion": [...trained, "fdp", "placement-training"],
  internship: ["internship"],
  achievement: ["achievement", "position", "sports-day", "cultural-fest", "hackathon", "annual-day", "staff-awards"],
  "coaching-achiever": ["achievement"], "coaching-merit": ["achievement"], "coaching-topper": ["achievement"], "coaching-hindi": ["achievement"],
  "coaching-course": course,
  "it-course": course, "it-security": course, "it-software": trained, "it-proficiency": ["achievement"],
  "beauty-makeup": course, "beauty-hair": course, "beauty-skincare": course, "beauty-hindi": trained,
  "healthcare-training": trained, "healthcare-first-aid": trained, "healthcare-wellness": course, "healthcare-hindi": trained,
  "skills-agriculture": ["training"], "skills-trade": course, "skills-hindi": trained, "skills-marathi": trained,
  "event-workshop": ["participation", "workshop"],
  "event-appreciation": ["appreciation", ...anyEvent],
  "event-volunteer": ["service", "appreciation", "volunteer-drive", "convocation", "sports-day", "cultural-fest", "annual-day"],
  "event-competition": ["achievement", "position", "sports-day", "cultural-fest", "hackathon", "annual-day"],
  "event-hindi": ["participation", ...anyEvent],
  "corporate-service": ["service", "staff-awards"], "corporate-employee": ["achievement", "staff-awards"], "corporate-leadership": ["achievement", "staff-awards"],
  "corporate-training": trained,
  // Held back until a native speaker signs off each language. The wording is the same in all four.
  ...Object.fromEntries(["tamil", "telugu", "kannada", "malayalam"].flatMap((language): [string, LabelId[]][] => [
    [`event-${language}`, ["participation", ...anyEvent]], [`coaching-${language}`, ["achievement"]],
    ...["it", "beauty", "healthcare", "skills"].map((sector): [string, LabelId[]] => [`${sector}-${language}`, trained]),
  ])),
};

/** "F.D.P." and "Runner-up" become "fdp" and "runner up". Indian vowel signs are kept. */
const plain = (text: string) => text.normalize("NFC").toLowerCase().replace(/[.'’]/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

const phrases = (Object.entries(names) as [LabelId, string[]][])
  .flatMap(([label, aliases]) => aliases.map((alias) => ({ label, phrase: ` ${plain(alias)} ` })))
  .sort((a, b) => b.phrase.length - a.phrase.length);
const fillers = new Set(["certificate", "certificates", "template", "templates", "design", "designs", "a", "for", "of", "the", "in", "and"]);

/** Every occasion and purpose named in the query must fit the design, and every other word must appear in its description. */
export function searchDesigns(query: string, designs: CertificateDesign[]) {
  let rest = ` ${plain(query)} `;
  const wanted: LabelId[] = [];
  for (const { label, phrase } of phrases) {
    if (!rest.includes(phrase)) continue;
    wanted.push(label);
    rest = rest.split(phrase).join(" | "); // keeps the words on either side from joining into another phrase
  }
  const words = rest.split(/[\s|]+/).filter((word) => word && !fillers.has(word));
  return designs.filter((design) => {
    const labels = designLabels[design.id] ?? [];
    const keywords = plain([design.name, design.category, design.searchTerms, ...labels.flatMap((label) => names[label])].join(" "));
    return wanted.every((label) => labels.includes(label)) && words.every((word) => keywords.includes(word));
  });
}
