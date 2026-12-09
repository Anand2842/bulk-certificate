import { Helmet } from "react-helmet-async";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { MAX_CERTIFICATE_BATCH_SIZE } from "@/lib/certificate-issuance";
import { FREE_CERTIFICATES } from "@/lib/pricing";

const faqs = [
  {
    question: "How many certificates can I issue at once?",
    answer: `One batch can include up to ${MAX_CERTIFICATE_BATCH_SIZE.toLocaleString("en-IN")} recipients. You need one available credit per recipient. Split larger spreadsheets into separate batches.`,
  },
  {
    question: "What comes with a free account?",
    answer: `You start with ${FREE_CERTIFICATES} certificate credits. Use a credit to issue a personalized PDF with QR verification. You can buy more credits when you need them.`,
  },
  {
    question: "Do I need a spreadsheet?",
    answer: "You can type a single recipient’s details by hand. For a group, upload a CSV or Excel file with a header row and a name for each recipient.",
  },
  {
    question: "What does someone see when they scan the QR code?",
    answer: "The code opens the public verification page. For an active certificate, it shows the recipient’s name, issuer, issue date, certificate ID, status, and any extra fields the issuer published.",
  },
  {
    question: "Which spreadsheet details become public?",
    answer: "During review, you choose which extra fields to publish, such as a course title or workshop date. Other spreadsheet columns stay off the verification page.",
  },
  {
    question: "Can the verification page show our logo?",
    answer: "Yes. The verification page displays the issuing organization’s name and its logo when the organization has added one.",
  },
  {
    question: "What happens if a certificate is revoked?",
    answer: "The original QR code still opens the record. The verification page marks the certificate as revoked, so someone checking an earlier PDF can see its current status.",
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
    <section aria-labelledby="faq" className="page-width py-12 sm:py-16">
      <Helmet><script type="application/ld+json">{JSON.stringify(faqSchema)}</script></Helmet>
      <div className="mx-auto max-w-3xl">
        <h2 id="faq" tabIndex={-1} className="landing-title mb-5 sm:mb-7">Frequently asked questions</h2>
        <Accordion type="single" collapsible className="border-t">
          {faqs.map(({ question, answer }) => (
            <AccordionItem key={question} value={question}>
              <AccordionTrigger className="gap-3 text-left font-semibold">{question}</AccordionTrigger>
              <AccordionContent className="leading-relaxed text-muted-foreground">{answer}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  );
}
