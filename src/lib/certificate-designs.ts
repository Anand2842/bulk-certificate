import type { PreviewField } from "@/components/CertificatePreview";
import type { Tables } from "@/integrations/supabase/types";
import { defaultCertificatePage } from "@/lib/certificate-page";
import type { IssuanceTemplate } from "@/lib/certificate-issuance";
import { languages } from "../../supabase/functions/_shared/languages.ts";
import sectorDesigns from "./sector-designs.json";

type Design = {
  id: string;
  name: string;
  title?: string;
  category: string;
  searchTerms?: string;
  sector?: string;
  language?: string;
  surface: string;
  artwork: string;
  sampleName: string;
  sampleData: Record<string, string>;
  fields: PreviewField[];
};

function field(key: string, label: string, y: number, size: number, color: string, align: "center" | "left" = "center"): PreviewField {
  return {
    id: key, field_key: key, label, x_position: align === "left" ? 8.55 : 50, y_position: y,
    font_size: size, font_color: color, font_weight: key === "recipient_name" ? "bold" : "normal",
    text_align: align, vertical_align: "middle", max_width: 606,
    fit_mode: "shrink_wrap", min_font_size: 8, max_lines: key === "recipient_name" ? 2 : 1,
  };
}

/** For artwork with wording just above and below the name: a long name gets smaller instead of taking a second line. */
const oneLine = (name: PreviewField): PreviewField => ({ ...name, max_lines: 1 });

/** The six Qertiva template families, from the Visual Asset Kit. */
const families: Design[] = [
  {
    id: "signal", name: "Signal", category: "Flagship · Qertiva red", title: "Certificate of completion", searchTerms: "certificate of completion course",
    surface: "bg-[#fbe3e2]", artwork: "/designs/signal.png", sampleName: "Aarav Sharma",
    sampleData: { course: "Advanced Data Analytics", date: "12 December 2026" },
    fields: [
      field("recipient_name", "Recipient name", 47, 42, "#121216"),
      field("course", "Course or programme", 67.5, 22, "#121216"),
      field("date", "Completion date", 73, 14, "#5A5A63"),
    ],
  },
  {
    id: "heritage", name: "Heritage", category: "Formal · double rule", title: "Certificate of completion", searchTerms: "certificate of completion course",
    surface: "bg-[#f1e7d0]", artwork: "/designs/heritage.png", sampleName: "Ananya Sharma",
    sampleData: { course: "Classical Studies", date: "12 December 2026" },
    fields: [
      field("recipient_name", "Recipient name", 47, 42, "#3E3524"),
      field("course", "Course or programme", 67.5, 22, "#3E3524"),
      field("date", "Completion date", 73, 14, "#6E6146"),
    ],
  },
  {
    id: "midnight", name: "Midnight", category: "Premium · ink field", title: "Certificate of completion", searchTerms: "certificate of completion course",
    surface: "bg-[#dedbe0]", artwork: "/designs/midnight.png", sampleName: "Kabir Singh",
    sampleData: { course: "Executive Leadership", date: "12 December 2026" },
    fields: [
      field("recipient_name", "Recipient name", 47, 42, "#FAF6F0"),
      field("course", "Course or programme", 67.5, 22, "#FAF6F0"),
      field("date", "Completion date", 73, 14, "#B9B4AB"),
    ],
  },
  {
    id: "swiss", name: "Swiss", category: "Minimal · left aligned", title: "Certificate of completion", searchTerms: "certificate of completion course",
    surface: "bg-[#dfe7fb]", artwork: "/designs/swiss.png", sampleName: "Sofia Rossi",
    sampleData: { course: "UX Design", date: "12 December 2026" },
    fields: [
      field("recipient_name", "Recipient name", 47, 42, "#121216", "left"),
      field("course", "Course or programme", 67.5, 22, "#121216", "left"),
      field("date", "Completion date", 73, 14, "#5A5A63", "left"),
    ],
  },
  {
    id: "verdant", name: "Verdant", category: "Fresh · soft green", title: "Certificate of completion", searchTerms: "certificate of completion course",
    surface: "bg-[#dcebdd]", artwork: "/designs/verdant.png", sampleName: "Priya Nair",
    sampleData: { course: "Sustainable Agriculture", date: "12 December 2026" },
    fields: [
      field("recipient_name", "Recipient name", 47, 42, "#1E3A28"),
      field("course", "Course or programme", 67.5, 22, "#1E3A28"),
      field("date", "Completion date", 73, 14, "#46604F"),
    ],
  },
  {
    id: "royal", name: "Royal", category: "Ceremonial · violet", title: "Certificate of completion", searchTerms: "certificate of completion course",
    surface: "bg-[#e5e0f4]", artwork: "/designs/royal.png", sampleName: "Rohan Mehta",
    sampleData: { course: "Honours in Mathematics", date: "12 December 2026" },
    fields: [
      field("recipient_name", "Recipient name", 47, 42, "#2E2452"),
      field("course", "Course or programme", 67.5, 22, "#2E2452"),
      field("date", "Completion date", 73, 14, "#5F5585"),
    ],
  },
];

/** Text colours that read on each family's paper: the name and course, then the date. */
const familyLook: Record<string, { surface: string; ink: string; muted: string }> = {
  signal: { surface: "bg-[#ece7df]", ink: "#121216", muted: "#55555E" },
  heritage: { surface: "bg-[#f1e7d0]", ink: "#33291A", muted: "#66593F" },
  midnight: { surface: "bg-[#dedbe0]", ink: "#FAF6F0", muted: "#C2BDB4" },
  swiss: { surface: "bg-[#e6e8ee]", ink: "#121216", muted: "#55555E" },
  verdant: { surface: "bg-[#dde8e2]", ink: "#16241E", muted: "#3B4A43" },
  royal: { surface: "bg-[#e5e0f4]", ink: "#1D1830", muted: "#4A4460" },
};

export const designSectors: Record<string, string> = {
  coaching: "Coaching",
  it: "Computer & IT",
  beauty: "Beauty",
  healthcare: "Healthcare",
  skills: "Skills & vocational",
  events: "Events",
  corporate: "Corporate awards",
};
/** Hindi and Marathi designs were already public when the sign-off rule began. Every other language waits for its reviewer. */
const offeredLanguages = languages.filter(({ code, signedOff }) => signedOff || code === "hi" || code === "mr");
const offeredNames = offeredLanguages.map(({ name }) => name);
/** For copy: "English, Hindi or Marathi". */
export const designLanguages = `${offeredNames.slice(0, -1).join(", ")} or ${offeredNames.at(-1)}`;

/** Designs for particular sectors, at least five in each family. Artwork: scripts/render-sector-designs.mjs. */
const allSectorTemplates = sectorDesigns.map((design): Design => {
  const { surface, ink, muted } = familyLook[design.family];
  const align = design.family === "swiss" ? "left" : "center";
  const spoken = languages.find(({ code }) => code === design.lang && code !== "en");
  const language = spoken?.name;
  return {
    id: design.id, name: design.title, sector: design.sector, language, surface,
    category: [designSectors[design.sector], language].filter(Boolean).join(" · "),
    searchTerms: [design.sampleDetail, design.family, design.line, spoken?.nativeName].join(" "),
    artwork: `/designs/sectors/${design.id}.png`, sampleName: design.sampleName,
    sampleData: { [design.detailKey]: design.sampleDetail, date: design.sampleDate },
    fields: [
      field("recipient_name", "Recipient name", 47, 42, ink, align),
      field(design.detailKey, design.detailLabel, 67.5, 22, ink, align),
      field("date", design.dateLabel, 73, 14, muted, align),
    ],
  };
});

const sectorTemplates = allSectorTemplates.filter(({ language }) => !language || offeredNames.includes(language));

export const certificateDesigns: Design[] = [
  ...families,
  {
    id: "completion", name: "Certificate of completion", category: "Courses",
    surface: "bg-[#fbe7db]", artwork: "/designs/completion.png", sampleName: "Ananya Rao",
    sampleData: { course: "Foundations of Design" },
    fields: [
      oneLine(field("recipient_name", "Recipient name", 52, 42, "#6c3027")),
      field("course", "Course or programme", 70, 24, "#865c4d"),
    ],
  },
  {
    id: "participation", name: "Certificate of participation", category: "Events & workshops",
    searchTerms: "workshop conference seminar attendance",
    surface: "bg-[#dceeea]", artwork: "/designs/participation.png", sampleName: "Avery Patel",
    sampleData: { event: "Design Together Workshop", date: "14 May 2026" },
    fields: [
      oneLine(field("recipient_name", "Recipient name", 52, 42, "#103f41")),
      field("event", "Event or workshop", 66, 24, "#246966"),
      field("date", "Event date", 74, 16, "#246966"),
    ],
  },
  {
    id: "appreciation", name: "Certificate of appreciation", category: "Recognition",
    searchTerms: "thank you volunteer contribution",
    surface: "bg-[#f5e3e9]", artwork: "/designs/appreciation.png", sampleName: "Maya Sharma",
    sampleData: { contribution: "Mentoring our community design team", date: "14 May 2026" },
    fields: [
      oneLine(field("recipient_name", "Recipient name", 52, 42, "#572843")),
      field("contribution", "Contribution", 66, 23, "#754860"),
      field("date", "Recognition date", 74, 16, "#754860"),
    ],
  },
  {
    id: "training-completion", name: "Training completion certificate", category: "Professional development",
    searchTerms: "training programme program course",
    surface: "bg-[#dfebf8]", artwork: "/designs/training-completion.png", sampleName: "Riya Menon",
    sampleData: { programme: "Data Literacy Essentials", date: "14 May 2026" },
    fields: [
      oneLine(field("recipient_name", "Recipient name", 52, 42, "#1d375a")),
      field("programme", "Training programme", 66, 24, "#355b80"),
      field("date", "Completion date", 74, 16, "#355b80"),
    ],
  },
  {
    id: "internship", name: "Internship certificate", category: "Work experience",
    searchTerms: "intern placement traineeship",
    surface: "bg-[#f4e9cf]", artwork: "/designs/internship.png", sampleName: "Kabir Shah",
    sampleData: { role: "Product Design Intern", period: "May to July 2026" },
    fields: [
      oneLine(field("recipient_name", "Recipient name", 52, 42, "#473918")),
      field("role", "Internship role", 66, 24, "#695226"),
      field("period", "Internship period", 74, 16, "#695226"),
    ],
  },
  {
    id: "achievement", name: "Certificate of achievement", category: "Awards",
    surface: "bg-[#e2e7fd]", artwork: "/designs/achievement.png", sampleName: "Nisha Kapoor",
    sampleData: { achievement: "Excellence in visual design" },
    fields: [
      oneLine(field("recipient_name", "Recipient name", 55, 42, "#1d2d70")),
      field("achievement", "Achievement", 72, 24, "#394481"),
    ],
  },
  {
    id: "birth", name: "Birth certificate", category: "Vital records",
    surface: "bg-[#dcece3]", artwork: "/designs/birth.png", sampleName: "Aarav Mehta",
    sampleData: { date_of_birth: "14 May 2026", place_of_birth: "Pune, India" },
    fields: [
      oneLine(field("recipient_name", "Child’s full name", 46.5, 40, "#234c40")),
      field("date_of_birth", "Date of birth", 65.5, 23, "#234c40"),
      field("place_of_birth", "Place of birth", 76, 21, "#234c40"),
    ],
  },
  ...sectorTemplates,
];

/** Drawn, but not offered until a native speaker has signed off the language. */
export const unreviewedDesigns = allSectorTemplates.filter((design) => !sectorTemplates.includes(design));

/** The groups a gallery can show. "Classic" holds the six families; "General" the older single designs. */
export const designGroups: { id: string; label: string; designs: Design[] }[] = [
  { id: "classic", label: "Classic", designs: families },
  ...Object.entries(designSectors).map(([id, label]) => ({ id, label, designs: sectorTemplates.filter(({ sector }) => sector === id) })),
  { id: "regional", label: "Indian languages", designs: sectorTemplates.filter(({ language }) => language) },
  { id: "general", label: "General", designs: certificateDesigns.filter((design) => !families.includes(design) && !sectorTemplates.includes(design)) },
];

export const templateFamilies = certificateDesigns.slice(0, families.length);
export type CertificateDesign = (typeof certificateDesigns)[number];
export type SavedDesign = Pick<Tables<"templates">, "id" | "name" | "background_url" | "width_px" | "height_px">;

export const designSignupPath = (designId: string) => `/login?mode=signup&design=${encodeURIComponent(designId)}`;

export const designSettings = {
  width_px: defaultCertificatePage.width,
  height_px: defaultCertificatePage.height,
  show_org_name: true,
  show_qr_code: true,
  show_certificate_id: true,
  qr_code_x: 89,
  qr_code_y: 88,
  qr_size: 80,
  cert_id_x: 50,
  cert_id_y: 90,
  org_name_x: 50,
  org_name_y: 86,
};

export const pendingDesignPrefix = "Preparing built-in design: ";

export function builtInIssuanceTemplate(design: CertificateDesign): IssuanceTemplate {
  return {
    ...designSettings, name: design.name, title: design.title, background_url: design.artwork,
    logo_url: null, signature_url: null, seal_url: null,
    logo_x: 0, logo_y: 0, logo_width: 0, logo_height: 0,
    signature_x: 0, signature_y: 0, signature_width: 0, signature_height: 0,
    seal_x: 0, seal_y: 0, seal_width: 0, seal_height: 0,
  };
}
