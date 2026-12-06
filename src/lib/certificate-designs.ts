import type { PreviewField } from "@/components/CertificatePreview";
import type { Tables } from "@/integrations/supabase/types";

type Design = {
  id: string;
  name: string;
  category: string;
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
  };
}

export const certificateDesigns: Design[] = [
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
    id: "completion", name: "Certificate of completion", category: "Courses & workshops",
    surface: "bg-[#fbe7db]", artwork: "/designs/completion.png", sampleName: "Ananya Rao",
    sampleData: { course: "Foundations of Design" },
    fields: [
      field("recipient_name", "Recipient name", 52, 42, "#6c3027"),
      field("course", "Course or programme", 70, 24, "#865c4d"),
    ],
  },
];

export type CertificateDesign = (typeof certificateDesigns)[number];
export type SavedDesign = Pick<Tables<"templates">, "id" | "name" | "background_url">;

export const designSettings = {
  width_px: 842,
  height_px: 595,
  show_org_name: true,
  show_qr_code: true,
  show_certificate_id: true,
  qr_code_x: 89,
  qr_code_y: 88,
  cert_id_x: 50,
  cert_id_y: 90,
  org_name_x: 50,
  org_name_y: 86,
};

export const pendingDesignPrefix = "Preparing built-in design: ";
