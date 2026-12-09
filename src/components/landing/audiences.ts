import { CalendarDays, GraduationCap, MicVocal } from "lucide-react";

export const audiences = [
  {
    id: "conferences", label: "Conferences", icon: MicVocal, color: "bg-[#f8ede6] text-[#89462d]",
    description: "Thank speakers with a certificate of appreciation. Give attendees a record of the sessions they joined.",
    templates: [
      { id: "appreciation", label: "Appreciation template" },
      { id: "participation", label: "Participation template" },
    ],
  },
  {
    id: "events", label: "Events", icon: CalendarDays, color: "bg-[#e1f0eb] text-[#265e53]",
    description: "Turn your workshop or webinar attendance list into participation certificates that name the event and date.",
    templates: [{ id: "participation", label: "Participation template" }],
  },
  {
    id: "certifications", label: "Certifications", icon: GraduationCap, color: "bg-[#ebe6fa] text-[#603a97]",
    description: "Give learners a completion certificate for the course or training program they finished.",
    templates: [{ id: "completion", label: "Completion template" }, { id: "training-completion", label: "Training template" }],
  },
];
