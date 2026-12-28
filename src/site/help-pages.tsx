import type { ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button-variants";
import { creditPacks, ENTERPRISE_EMAIL, formatRupees, FREE_CERTIFICATES } from "@/lib/pricing";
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
      <Block title="Hindi and other Devanagari names">
        <p>Type them in Unicode, for example with Google Input Tools. Text in an old font such as Kruti Dev will not print correctly. If you save a CSV from Excel, choose “CSV UTF-8”. If names look like boxes or random letters in the preview, that is the reason.</p>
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
          <>{strong("Type:")} PNG or JPEG. If your design is a PDF, a Canva file or a Word file, export it as PNG first.</>,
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
    slug: "qr-validity", heading: "How long QR codes work", title: "QR Code Validity and Extension | Qertiva Help",
    description: "Every Qertiva certificate can be verified for one year from issue. What a scan shows after that, and how to extend it for one credit per certificate.",
    summary: "One year from issue, what happens next and how to extend.",
    intro: <p>Every certificate can be verified for one year from the day you issue it. You can extend it a year at a time, for one credit per certificate.</p>,
    body: <>
      <Block title="What a scan shows">
        <Table caption="What a scan shows" head={["Status", "What it means"]} rows={[
          ["Verified", "The certificate is genuine and within its validity."],
          ["Validity ended", "You issued it, but the year is over and it has not been extended."],
          ["Revoked", "You cancelled it."],
          ["Replaced", "You reissued it, for example to correct a name."],
          ["Not recognised", "The code does not match any certificate we hold."],
        ]} />
      </Block>
      <Block title="Extend by a year">
        <Steps items={[
          "Open your dashboard. Batches that end within 60 days are listed there.",
          "Choose one certificate or the whole batch.",
          "Press “Extend a year”. It uses one credit for each certificate.",
        ]} />
        <p>You can extend before or after the end date. If you extend early, the extra year is added to the current end date, so you lose nothing.</p>
      </Block>
      <Block title="If you do not extend"><p>Nothing is deleted. The PDF still opens, and a scan still finds the record and says you issued it.</p></Block>
    </>,
  },
  {
    slug: "pricing-and-gst", heading: "Prices and GST", title: "Prices, Credits, Receipts and GST | Qertiva Help",
    description: "What Qertiva costs, how free certificates and credits work, which plans are in the launch offer, and whether GST is charged.",
    summary: "Free certificates, credit packs, the launch offer and receipts.",
    intro: <p>Your organisation gets {FREE_CERTIFICATES} certificates free every year, QR code included. After that you buy credits in packs. One credit issues one certificate.</p>,
    body: <>
      <Block title="Credit packs">
        <Table caption="Credit packs" head={["Pack", "Certificates", "Until 18 February 2027", "Full price"]} rows={[
          ...creditPacks.map(({ name, quantity, launchPaise, pricePaise }) => [name, quantity.toLocaleString("en-IN"), formatRupees(launchPaise), formatRupees(pricePaise)]),
          ["Enterprise", "10,000 or more", "Not in the offer", "Custom"],
        ]} />
        <p>The launch offer is 50% off Starter, Growth and Institute until 18 February 2027. Enterprise is priced separately and is not part of the offer.</p>
      </Block>
      <Block title="How credits work">
        <Bullets items={[
          "Free certificates are used first, then credits you bought.",
          "The free year starts with your first certificate. Unused free certificates do not carry over.",
          "Bought credits do not expire.",
          "Reissuing a certificate, or extending it by a year, uses one credit.",
          "Organisations that share an email domain share one free allowance.",
        ]} />
      </Block>
      <Block title="GST and receipts">
        <p>The price shown is the price you pay. We do not charge GST at present, so we cannot give a GST tax invoice or a GST number for input credit. You can print a payment receipt from your credits page after every purchase.</p>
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
    intro: <p>We can refund credits you bought and have not used. Used credits cannot be refunded, because those certificates have been issued.</p>,
    body: <>
      <Block title="Ask for a refund">
        <Steps items={[
          <>Email <a href={`mailto:${ENTERPRISE_EMAIL}?subject=Refund`} className="underline underline-offset-4">{ENTERPRISE_EMAIL}</a> from the address on your account.</>,
          "Include the payment ID from your receipt and how many credits you want refunded.",
          "We take those credits off your account and send the money back to the way you paid.",
        ]} />
        <p>The refund is worked out from what you paid per credit. If you bought 500 credits for {formatRupees(creditPacks[1].launchPaise)} and used 100, the refund for the other 400 is {formatRupees(Math.floor(creditPacks[1].launchPaise * 400 / 500))}.</p>
      </Block>
      <Block title="When the money arrives"><p>Usually 5 to 7 working days after we send it, depending on your bank. Your credits page shows when a refund is on its way and when it is complete.</p></Block>
      <Block title="A mistake on a certificate"><p>You do not need a refund for a wrong name. Reissue the certificate with the correct details. It uses one credit, and the old code then shows that it was replaced.</p></Block>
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
