import { creditPacks, formatRupees, FREE_CERTIFICATES } from "@/lib/pricing";
import { Block, Faqs, Generator, Intro, Samples, StartButton, Steps, type SitePage } from "./site";

/** Where adverts and the social profiles point. Unlisted, so it does not compete with the home page in search. */
export const freePage: SitePage = {
  path: "/free-certificates",
  unlisted: true,
  title: `${FREE_CERTIFICATES} Free Certificates a Year, with QR Code | Qertiva`,
  description: `Make ${FREE_CERTIFICATES} certificates a year free, each with its own QR code. Upload a CSV or Excel sheet and download PDFs.`,
  body: <>
    <Intro mark="Free every year" title={`${FREE_CERTIFICATES} certificates free. Every one with a QR code.`} actions={<StartButton>Make your first certificate</StartButton>}>
      <p>Upload your list, pick a design, and download a PDF for every person. Anyone can scan a certificate to check that you issued it.</p>
    </Intro>
    <Block title="Scan one" wide>
      <p className="max-w-[46rem]">Point your phone’s camera at the code on either sample. It opens our verification page, where anyone can check a certificate without an account.</p>
      <Samples ids={["coaching-achiever", "it-course"]} />
    </Block>
    <Block title="How it works">
      <Steps items={["Create an account with your email address. No card is needed.", "Pick a design or upload your own.", "Upload a CSV or Excel sheet, or type one name by hand.", "Check the preview, issue, and download the PDFs."]} />
    </Block>
    <Faqs faqs={[
      { question: "What happens after the free certificates?", answer: `You can stop there, or buy credits. ${creditPacks[0].quantity} certificates cost ${formatRupees(creditPacks[0].launchPaise)} until 18 February 2027, and ${formatRupees(creditPacks[0].pricePaise)} after that.` },
      { question: "Do the free certificates have a watermark?", answer: "No. They have the same QR code and lifetime verification as paid ones. Qertiva’s name appears in small print under the QR code, in emails to recipients and on the verification page. From the Growth pack upwards, only your name shows." },
      { question: "How long does the QR code work?", answer: "For the lifetime of the certificate, for as long as Qertiva operates. There is no renewal fee." },
    ]} />
    <Generator title="Issue proof." />
  </>,
};
