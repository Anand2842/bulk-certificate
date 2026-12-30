import { Building2, CalendarDays, GraduationCap, School } from "lucide-react";

export const audiences = [
  {
    id: "institutes", label: "Institutes", icon: GraduationCap,
    headline: "Your institute’s name, provable on every certificate.",
    description: "Issue course and completion certificates in bulk from your own template and student list. Any employer can verify each one with a single scan.",
    templates: [{ id: "signal", label: "Signal template" }, { id: "heritage", label: "Heritage template" }],
  },
  {
    id: "training-centres", label: "Training centres", icon: School,
    headline: "Batch ends Friday. Certificates out Friday.",
    description: "Upload the batch list, pick a template, generate. Names and details land exactly where they belong, with no retyping.",
    templates: [{ id: "verdant", label: "Verdant template" }, { id: "internship", label: "Internship template" }],
  },
  {
    id: "companies", label: "Companies", icon: Building2,
    headline: "Training records that answer for themselves.",
    description: "Issue training, compliance and recognition certificates with a verifiable record behind every one: who was issued what, and when.",
    templates: [{ id: "swiss", label: "Swiss template" }, { id: "midnight", label: "Midnight template" }],
  },
  {
    id: "event-organisers", label: "Event organisers", icon: CalendarDays,
    headline: "Five hundred names. One upload.",
    description: "Workshops, conferences, competitions. Generate every participant certificate from your registration sheet.",
    templates: [{ id: "participation", label: "Participation template" }, { id: "appreciation", label: "Appreciation template" }],
  },
];
