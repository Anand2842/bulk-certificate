import type { PreviewField } from "@/components/CertificatePreview";
import type { Tables } from "@/integrations/supabase/types";
import { defaultCertificatePage } from "@/lib/certificate-page";
import type { IssuanceTemplate } from "@/lib/certificate-issuance";

type Design = {
  id: string;
  name: string;
  category: string;
  searchTerms?: string;
  surface: string;
  artwork: string;
  sampleName: string;
  sampleData: Record<string, string>;
  fields: PreviewField[];
};

function field(key: string, label: string, y: number, size: number, color: string): PreviewField {
  return {
    id: key, field_key: key, label, x_position: 50, y_position: y,
    font_size: size, font_color: color, font_weight: key === "recipient_name" ? "bold" : "normal",
    text_align: "center", vertical_align: "middle", max_width: 606,
    fit_mode: "shrink_wrap", min_font_size: 8, max_lines: key === "recipient_name" ? 2 : 1,
  };
}

export const certificateDesigns: Design[] = [
  {
    id: "completion", name: "Certificate of completion", category: "Courses",
    surface: "bg-[#fbe7db]", artwork: "/designs/completion.png", sampleName: "Ananya Rao",
    sampleData: { course: "Foundations of Design" },
    fields: [
      field("recipient_name", "Recipient name", 52, 42, "#6c3027"),
      field("course", "Course or programme", 70, 24, "#865c4d"),
    ],
  },
  {
    id: "participation", name: "Certificate of participation", category: "Events & workshops",
    searchTerms: "workshop conference seminar attendance",
    surface: "bg-[#dceeea]", artwork: "/designs/participation.png", sampleName: "Avery Patel",
    sampleData: { event: "Design Together Workshop", date: "14 May 2026" },
    fields: [
      field("recipient_name", "Recipient name", 52, 42, "#103f41"),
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
      field("recipient_name", "Recipient name", 52, 42, "#572843"),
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
      field("recipient_name", "Recipient name", 52, 42, "#1d375a"),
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
      field("recipient_name", "Recipient name", 52, 42, "#473918"),
      field("role", "Internship role", 66, 24, "#695226"),
      field("period", "Internship period", 74, 16, "#695226"),
    ],
  },
  {
    id: "achievement", name: "Certificate of achievement", category: "Awards",
    surface: "bg-[#e2e7fd]", artwork: "/designs/achievement.png", sampleName: "Nisha Kapoor",
    sampleData: { achievement: "Excellence in visual design" },
    fields: [
      field("recipient_name", "Recipient name", 55, 42, "#1d2d70"),
      field("achievement", "Achievement", 72, 24, "#394481"),
    ],
  },
  {
    id: "birth", name: "Birth certificate", category: "Vital records",
    surface: "bg-[#dcece3]", artwork: "/designs/birth.png", sampleName: "Aarav Mehta",
    sampleData: { date_of_birth: "14 May 2026", place_of_birth: "Pune, India" },
    fields: [
      field("recipient_name", "Child’s full name", 46.5, 40, "#234c40"),
      field("date_of_birth", "Date of birth", 65.5, 23, "#234c40"),
      field("place_of_birth", "Place of birth", 76, 21, "#234c40"),
    ],
  },
];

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
    ...designSettings, name: design.name, background_url: design.artwork,
    logo_url: null, signature_url: null, seal_url: null,
    logo_x: 0, logo_y: 0, logo_width: 0, logo_height: 0,
    signature_x: 0, signature_y: 0, signature_width: 0, signature_height: 0,
    seal_x: 0, seal_y: 0, seal_width: 0, seal_height: 0,
  };
}
