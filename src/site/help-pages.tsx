import type { ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button-variants";
import { COUPON_NOTE, creditPacks, ENTERPRISE_EMAIL, ENTERPRISE_NOTE, formatRupees, FREE_CERTIFICATES, LAUNCH_OFFER, LAUNCH_OFFER_DATES, workedExample } from "@/lib/pricing";
import { Block, Bullets, Intro, Related, Steps, Table, whatsAppLink, type SitePage } from "./site";

type Article = { slug: string; heading: string; title: string; description: string; summary: string; intro: ReactNode; body: ReactNode };

const strong = (text: string) => <strong>{text}</strong>;

const articles: Article[] = [
  {
    slug: "csv-format", heading: "Prepare your sheet", title: "How to Prepare a CSV or Excel Sheet for Certificates | Qertiva Help",
    description: "Set up a CSV or Excel sheet for bulk certificates: headings, one person per row, Hindi names, leading zeros and the errors to look out for.",
    summary: "Headings, Hindi names, leading zeros and common errors.",
    intro: <p>Put headings in the first row and one person in each row after it. Only the name is required. Every other column can go on the certificate or be left out.</p>,
    body: <>
      <Block title="A sheet that works">
        <Table caption="Example sheet" head={["Name", "Email", "Course", "Date"]} rows={[["Neha Verma", "neha@example.com", "Tally and GST Accounting", "12 January 2027"], ["रोहित वर्मा", "rohit@example.com", "Tally and GST Accounting", "12 January 2027"]]} />
        <p><a href="/qertiva-sample-sheet.csv" download className={buttonVariants({ variant: "outline" })}>Download this sheet</a></p>
      </Block>
      <Block title="The rules">
        <Bullets items={[
          <>{strong("File types:")} CSV, XLSX, XLS or ODS.</>,
          <>{strong("Size:")} up to 10,000 people in one batch. Split a longer list.</>,
          <>{strong("Headings:")} every column needs its own heading. Two columns called “Date” will be refused.</>,
          <>{strong("Names:")} no blank names. The review step shows which rows are empty.</>,
          <>{strong("Spelling:")} names print exactly as typed, so check them before you upload.</>,
        ]} />
      </Block>
      <Block title="Names in Indian languages">
        <p>Names can be in Hindi, Marathi, Tamil, Telugu, Kannada or Malayalam, and one sheet can mix them with English. Check a few in the preview before you issue. Type them in Unicode, for example with Google Input Tools. Text in an old font such as Kruti Dev will not print correctly. If you save a CSV from Excel, choose “CSV UTF-8”. If names look like boxes or random letters in the preview, that is the reason.</p>
      </Block>
      <Block title="Numbers that start with zero">
        <p>Excel turns 00124 into 124. Select the column, set its format to Text, and then type the numbers.</p>
      </Block>
      <Block title="More than one design in a batch">
        <p>Add a column such as “Design” with a word in each row, for example Topper or Completion. During review, choose it as the design column and match each word to a design.</p>
      </Block>
    </>,
  },
  {
    slug: "upload-your-template", heading: "Use your own template", title: "How to Upload Your Own Certificate Template | Qertiva Help",
    description: "Upload your certificate artwork as an image, place the name, details and QR code on it, and check it before you issue the batch.",
    summary: "Upload your artwork and place the name, details and QR code.",
    intro: <p>Export your certificate as an image with the name, date and other changing details left blank. Qertiva prints those from your sheet.</p>,
    body: <>
      <Block title="Prepare the image">
        <Bullets items={[
          <>{strong("Type:")} PNG, JPEG or a one-page PDF. If your design is a Canva or Word file, export it as one of these first.</>,
          <>{strong("Size for printing:")} 3508 × 2480 pixels for A4 landscape. Smaller images look soft on paper.</>,
          <>{strong("Space:")} leave a clear area for the name, and a plain corner for the QR code.</>,
        ]} />
      </Block>
      <Block title="Add it to Qertiva">
        <Steps items={[
          "Open your dashboard and choose to upload a design.",
          "Set the page size to match your artwork, such as A4 landscape.",
          "Drag the name, course, date and other fields to where they belong.",
          "Place the QR code and code number on a plain, light area.",
          "Add your logo, signature or seal as separate images if they are not in the artwork.",
          "Save it, then issue one certificate to yourself and scan it.",
        ]} />
      </Block>
      <Block title="If long names do not fit"><p>Make the name area wider. Qertiva shrinks a long name or wraps it onto a second line to stay inside the area. Test with the longest name in your sheet.</p></Block>
      <Block title="If the QR code does not scan"><p>Move it off dark or patterned artwork, make it larger, and print at actual size. Aim for at least 2 cm on paper.</p></Block>
    </>,
  },
  {
    slug: "qr-validity", heading: "How long QR codes work", title: "How Long Certificate QR Codes Work | Qertiva Help",
    description: "Every Qertiva certificate can be verified for its lifetime, with no renewal fee. What a scan shows, and how to end a certificate’s validity yourself.",
    summary: "Lifetime verification, what a scan shows and how to end validity.",
    intro: <p>Every certificate, free or paid, stays verifiable for as long as Qertiva operates. There is no renewal fee.</p>,
    body: <>
      <Block title="What a scan shows">
        <Table caption="What a scan shows" head={["Status", "What it means"]} rows={[
          ["Record found — compare details", "The code matches a record you issued, and its status is Active."],
          ["Validity ended", "You issued it, and later marked it as expired."],
          ["Revoked", "You cancelled it."],
          ["Replaced", "You issued a new certificate in its place."],
          ["Not recognised", "The code does not match any certificate we hold."],
        ]} />
        <p>A QR code can be copied onto another certificate. So the page always asks the person checking to compare the name, issuer, dates and code number with the certificate they were given.</p>
      </Block>
      <Block title="If a certificate should expire"><p>Some certificates, such as safety training, have to be renewed. Open the certificate in your workspace and mark it as expired when its time is over. The record stays, and a scan says its validity has ended.</p></Block>
    </>,
  },
  {
    slug: "pricing-and-gst", heading: "Prices and GST", title: "Prices, Credits, Receipts and GST | Qertiva Help",
    description: "What Qertiva costs, how free certificates and credits work, which plans are in the launch offer, and whether GST is charged.",
    summary: "Free certificates, credit packs, the launch offer and receipts.",
    intro: <p>Your organisation gets {FREE_CERTIFICATES} free certificates every year, QR verification included. After that you buy credits in packs. One credit issues one certificate.</p>,
    body: <>
      <Block title="Credit packs">
        <Table caption="Credit packs" head={["Pack", "Certificates", LAUNCH_OFFER_DATES, "Full price"]} rows={[
          ...creditPacks.map(({ name, quantity, launchPaise, pricePaise }) => [name, quantity.toLocaleString("en-IN"), formatRupees(launchPaise), formatRupees(pricePaise)]),
          ["Enterprise", "10,000 or more", "Not in the offer", "Custom, ₹4–₹5 each"],
        ]} />
        <p>The launch offer is {LAUNCH_OFFER}. {COUPON_NOTE} You can buy a pack more than once. Before and after those dates, packs are sold at the full price.</p>
        <p><strong>Example.</strong> {workedExample(`${formatRupees(creditPacks[0].pricePaise)} (${formatRupees(creditPacks[0].launchPaise)} during the launch offer)`)}</p>
        <p><strong>Enterprise.</strong> {ENTERPRISE_NOTE} It is priced separately and is not part of the offer.</p>
      </Block>
      <Block title="How credits work">
        <Bullets items={[
          "Free certificates are used first, then credits you bought.",
          "The free year starts with your first certificate. Unused free certificates do not carry over.",
          "Bought credits stay in your balance while your account is active.",
          "Credits are used only when certificates are issued. If a batch cannot be issued, none are used.",
          "Reissuing a certificate uses one credit. Keeping one verifiable costs nothing.",
          "Organisations that share an email domain share one free allowance.",
        ]} />
      </Block>
      <Block title="GST and receipts">
        <p>No GST is charged. The price shown is the total payable. We give a payment receipt, not a GST tax invoice, so there is no input tax credit to claim. You can print a payment receipt from your credits page after every purchase.</p>
      </Block>
      <Block title="Paid, but no credits?">
        <p>Open your credits page and press “Check payment”. If the money has left your account and it still shows as unpaid, send us the payment ID from your bank or UPI message.</p>
      </Block>
    </>,
  },
  {
    slug: "refunds", heading: "Refunds", title: "Refunds for Unused Certificate Credits | Qertiva Help",
    description: "How to ask for a refund on Qertiva credits, what can be refunded, and when the money reaches you.",
    summary: "What can be refunded and how to ask.",
    intro: <p>You can ask for a refund of unused credits within 7 days of buying them. Used credits cannot be refunded, because those certificates have been issued. After 7 days, unused credits stay in your account.</p>,
    body: <>
      <Block title="Ask for a refund">
        <Steps items={[
          <>Email <a href={`mailto:${ENTERPRISE_EMAIL}?subject=Refund`} className="underline underline-offset-4">{ENTERPRISE_EMAIL}</a> from the address on your account.</>,
          "Include your organisation name, the payment ID from your receipt, the purchase date, the amount and the reason.",
          "We take those credits off your account and send the money back to the way you paid.",
        ]} />
        <p>The refund is worked out from what you paid per credit. If you bought 500 credits for {formatRupees(creditPacks[1].launchPaise)} and used 100, the refund for the other 400 is {formatRupees(Math.floor(creditPacks[1].launchPaise * 400 / 500))}. If you bought more than one pack, the oldest credits count as used first.</p>
      </Block>
      <Block title="When the money arrives"><p>Within 7 to 10 business days of approval. Your bank may take longer to show it. Your credits page shows when a refund is on its way and when it is complete.</p></Block>
      <Block title="A mistake on a certificate"><p>You do not need a refund for a wrong name, course or date. Open Manage beside the certificate and choose Correct details. The QR code stays the same and no credit is used. You can do this up to 3 times for each certificate. Printed copies do not change, so print it again if you need to. If it went to the wrong person, revoke it and reissue it. That uses one credit, and the old code then shows that it was replaced.</p></Block>
    </>,
  },
];

const base = "/help";
const hub = { name: "Help centre", path: base };
const links = articles.map(({ slug, heading }) => ({ path: `${base}/${slug}`, label: heading }));

const Contact = () => (
  <Block title="Still stuck?">
    <p>Tell us what you were doing and, if you have one, the certificate code or payment ID.</p>
    <p className="flex flex-wrap gap-3">
      <a href={`mailto:${ENTERPRISE_EMAIL}?subject=Help`} className={buttonVariants({ variant: "outline" })}>Email us</a>
      {whatsAppLink && <a href={whatsAppLink} className={buttonVariants({ variant: "outline" })}>Message us on WhatsApp</a>}
    </p>
  </Block>
);

export const helpPages: SitePage[] = [
  {
    path: base, title: "Help Centre | Qertiva", crumbs: [hub],
    description: "Help with Qertiva: preparing a sheet, using your own template, QR code validity, prices and GST, and refunds.",
    body: <>
      <Intro mark="Help" title="Help centre"><p>Short answers to the questions people ask most.</p></Intro>
      <section className="page-width">
        <ul className="grid gap-4 sm:grid-cols-2">
          {articles.map(({ slug, heading, summary }) => (
            <li key={slug}><a href={`${base}/${slug}`} className="group block h-full rounded-2xl border bg-card p-5">
              <h2 className="text-xl font-semibold group-hover:underline">{heading}</h2><p className="mt-1 text-muted-foreground">{summary}</p>
            </a></li>
          ))}
        </ul>
      </section>
      <Contact />
    </>,
  },
  ...articles.map((article): SitePage => ({
    path: `${base}/${article.slug}`, title: article.title, description: article.description,
    crumbs: [hub, { name: article.heading, path: `${base}/${article.slug}` }],
    body: <>
      <Intro mark="Help" title={article.heading}>{article.intro}</Intro>
      {article.body}
      <Contact />
      <Related title="More help" links={links.filter(({ path }) => path !== `${base}/${article.slug}`)} />
    </>,
  })),
];
