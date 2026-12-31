import { Helmet } from "react-helmet-async";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { MAX_CERTIFICATE_BATCH_SIZE } from "@/lib/certificate-issuance";
import { FREE_CERTIFICATES } from "@/lib/pricing";
import { SectionMark } from "./SectionMark";

const faqs = [
  {
    question: "What do I need to issue certificates with Qertiva?",
    answer: "Two things you already have: a blank certificate template (or choose one of ours) and a CSV or Excel sheet with names and details.",
  },
  {
    question: "How long does the QR code stay valid?",
    answer: "For the lifetime of the certificate, for as long as Qertiva operates. That covers free and paid certificates, and there is no renewal fee.",
  },
  {
    question: "Do certificates expire?",
    answer: "Not unless you end them. You can mark a certificate as expired from your workspace, for example when a safety course has to be repeated. The record stays, and a scan then says its validity has ended.",
  },
  {
    question: "Can Qertiva handle printed certificates?",
    answer: "Yes. Print Desk turns your artwork and name list into files for a printing press, with a QR code on every sheet. The organiser approves sample pages through a private link first, and you can reprint a single sheet with the same code. You or your printer do the printing.",
  },
  {
    question: "How many certificates can I issue at once?",
    answer: `One batch can include up to ${MAX_CERTIFICATE_BATCH_SIZE.toLocaleString("en-IN")} recipients. You need one available credit per recipient. Split larger spreadsheets into separate batches.`,
  },
  {
    question: "What comes with a free account?",
    answer: `${FREE_CERTIFICATES} certificates every year for your organisation, each with its QR code and verification page. The year starts with your first certificate. Buy credits when you need more.`,
  },
  {
    question: "Can we use our own certificate design?",
    answer: "Yes. Upload your own blank template and Qertiva places names, details, the QR code and the code number onto it. Or start from Qertiva’s template families: Signal, Heritage, Midnight, Swiss, Verdant and Royal.",
  },
  {
    question: "Do I need a spreadsheet?",
    answer: "You can type a single recipient’s details by hand. For a group, upload a CSV or Excel file with a header row and a name for each recipient.",
  },
  {
    question: "What does someone see when they scan the QR code?",
    answer: "The code opens the public verification page. For an active certificate, it shows the recipient’s name, issuer, issue date, code number, status, and any extra fields the issuer published. Compare these with the certificate you were given, because a QR code can be copied onto another one.",
  },
  {
    question: "Which spreadsheet details become public?",
    answer: "During review, you choose which extra fields to publish, such as a course title or workshop date. Other spreadsheet columns stay off the verification page.",
  },
  {
    question: "Can the verification page show our logo?",
    answer: "Yes. The verification page displays the issuing organisation’s name and its logo when the organisation has added one.",
  },
  {
    question: "What happens if a certificate is revoked?",
    answer: "The original QR code still opens the record. The verification page marks the certificate as revoked, so someone checking an earlier PDF can see its current status.",
  },
  {
    question: "What if a name is spelled wrong?",
    answer: "Correct it from your workspace, or approve the request a recipient sends from their private page. The QR code stays the same and shows the new name, and no credit is used. To change anything else, reissue the certificate.",
  },
  {
    question: "Can recipients add a certificate to LinkedIn?",
    answer: "Yes. The verification page has buttons to share the certificate on LinkedIn, and the details to copy into the certifications section of a profile.",
  },
  {
    question: "What is coming soon?",
    answer: "Sending by email and WhatsApp, automatic emails, end date reminders, offers on the verification page, API and Zoho CRM connections, alerts and comparisons, the verification page in Indian languages, and designs in Tamil, Telugu, Kannada and Malayalam. These are not available yet.",
  },
  {
    question: "How do I pronounce Qertiva?",
    answer: "ker-TEE-va. Q for QR, because every Qertiva certificate carries one.",
  },
];

const faqSchema = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: faqs.map(({ question, answer }) => ({
    "@type": "Question", name: question, acceptedAnswer: { "@type": "Answer", text: answer },
  })),
};

export default function FAQ() {
  return (
    <section aria-labelledby="faq" className="page-width grid gap-10 pb-20 sm:pb-28 lg:grid-cols-[.8fr_1.2fr] lg:gap-20">
      <Helmet><script type="application/ld+json">{JSON.stringify(faqSchema)}</script></Helmet>
      <div>
        <SectionMark>Questions</SectionMark>
        <h2 id="faq" tabIndex={-1} className="landing-title">Asked <em>first.</em></h2>
      </div>
      <div>
        <Accordion type="single" collapsible className="border-t-2 border-foreground">
          {faqs.map(({ question, answer }) => (
            <AccordionItem key={question} value={question}>
              <AccordionTrigger className="gap-3 py-5 text-left font-heading text-lg font-semibold sm:text-xl">{question}</AccordionTrigger>
              <AccordionContent className="max-w-[40rem] text-base leading-relaxed text-muted-foreground">{answer}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  );
}
