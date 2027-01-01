import { SectionMark } from "./SectionMark";

const ready = [
  { title: "Correct a mistake", detail: "Fix a misspelt name or a wrong detail after issuing. The QR code stays the same and shows the corrected record, and no credit is used." },
  { title: "A private page for each recipient", detail: "Send them its link. They can download the PDF, ask for a name correction, and share on WhatsApp, Facebook, X, Telegram and Instagram." },
  { title: "Share on LinkedIn", detail: "Anyone who opens the verification page can post it on LinkedIn, or copy the details into their profile." },
  { title: "Export the batch", detail: "Save PDFs, a spreadsheet of records or every verification link.", plan: "PNG pictures and one print file: from Growth" },
  { title: "Send a download link", detail: "Give someone the whole batch through a link that ends on the day you choose. Add a password if you like.", plan: "From Growth" },
  { title: "Add extra pages", detail: "Put a marksheet, completion record, internship letter or assessment behind each certificate. One QR code verifies all of it.", plan: "1 page with Growth, up to 10 with Institute" },
  { title: "See what happens next", detail: "Count how often your certificates are checked and shared. Full reports add opens, downloads and each course.", plan: "Full reports: from Growth" },
  { title: "Set an end date", detail: "Certificates stay valid for life. If a course has to be repeated, give them an end date and extend it when you need to." },
];

/** Built, but switched off for customers. Move an item to `ready` on the day its switch goes on. */
const soon = [
  { title: "Email and WhatsApp delivery", detail: "Send every certificate to its recipient, and see which ones arrived." },
  { title: "Automatic emails", detail: "Schedule sending, get regular reports, and send from your own address." },
  { title: "End date reminders", detail: "Tell recipients before a certificate ends, and let them ask for a renewal." },
  { title: "Offers on the verification page", detail: "Show your next course below the result, and collect enquiries." },
  { title: "API, webhooks and Zoho CRM", detail: "Connect Qertiva to the systems you already use." },
  { title: "Tamil, Telugu, Kannada and Malayalam designs", detail: "Six designs in each language, with names in the same script." },
  { title: "Verification in Indian languages", detail: "Read the result in Hindi, Marathi, Tamil, Telugu, Kannada or Malayalam." },
  { title: "Alerts and comparisons", detail: "Hear when checks rise sharply, and compare batches, courses and months." },
];

export default function Features() {
  return (
    <section aria-labelledby="features" className="page-width pb-20 sm:pb-28">
      <SectionMark>After you issue</SectionMark>
      <h2 id="features" tabIndex={-1} className="landing-title">Issued is <em>only the start.</em></h2>
      <h3 className="mt-12 border-t-2 border-foreground pt-5 text-2xl font-semibold">Ready to use</h3>
      <ul className="mt-6 grid gap-x-10 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
        {ready.map(({ title, detail, plan }) => (
          <li key={title}>
            <h4 className="text-xl font-semibold">{title}</h4>
            <p className="mt-2 text-muted-foreground">{detail}</p>
            {plan && <p className="mt-2 text-sm font-bold text-primary">{plan}</p>}
          </li>
        ))}
      </ul>
      <h3 className="mt-16 border-t-2 border-foreground pt-5 text-2xl font-semibold">On the way</h3>
      <ul className="mt-4 grid gap-x-10 md:grid-cols-2">
        {soon.map(({ title, detail }) => (
          <li key={title} className="border-b py-4">
            <h4 className="font-bold">{title} <span className="whitespace-nowrap font-medium text-primary">(coming soon)</span></h4>
            <p className="mt-1 text-muted-foreground">{detail}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
