import type { ReactNode } from "react";
import { POLICIES_APPROVED, SUPPORT_EMAIL } from "@/lib/business";
import { FREE_CERTIFICATES } from "@/lib/pricing";
import { Block, Bullets, Intro, Related, Table, type SitePage } from "./site";

// Approved by the lawyer on 30 December 2026. Published when VITE_POLICIES_APPROVED is "true".
// No backup or monitoring promise until both exist.
/** Has to match the Razorpay, PAN and bank records. */
const BUSINESS_NAME = "Meetpass";
const BUSINESS_ADDRESS = "Raiser, Near Bihar Gramin Bank, Munger, Bihar 811202, India";
const SUPPORT_PHONE = "+91 70047 41371";
const GRIEVANCE_OFFICER = "Anand, Manager (Operations)";
const GRIEVANCE_EMAIL = "aanand.ak15@gmail.com";

// The policy wording was supplied on 30 December 2026. Change it only with the approval of whoever signed it off.
const dates = "Effective date: 30 December 2026. Last updated: 31 December 2026.";
const support = `${SUPPORT_EMAIL} · ${SUPPORT_PHONE}`;
const officer = `${GRIEVANCE_OFFICER} · ${GRIEVANCE_EMAIL} · ${SUPPORT_PHONE}`;

/** A string is a paragraph, a list of strings is a bullet list. */
type Section = [title: string, ...content: (string | string[] | JSX.Element)[]];

const linked = (text: string): ReactNode => text.split(/([\w.]+@[\w.]+\w)/).map((part, index) =>
  index % 2 ? <a key={index} href={`mailto:${part}`} className="underline underline-offset-4">{part}</a> : part);
const sections = (list: Section[]) => list.map(([title, ...content]) => (
  <Block key={title} title={title}>
    {content.map((item, index) => typeof item === "string" ? <p key={index}>{linked(item)}</p>
      : Array.isArray(item) ? <Bullets key={index} items={item.map(linked)} /> : <div key={index}>{item}</div>)}
  </Block>
));

const terms: Section[] = [
  ["1. Who we are",
    `Qertiva (“Qertiva”, “we”, “us”, “our”) is a product operated by ${BUSINESS_NAME}, a proprietorship concern, having its registered address at ${BUSINESS_ADDRESS}.`,
    `Support: ${support}`,
    `Grievance Officer: ${officer}`,
    "By creating an account, purchasing credits, generating certificates, or otherwise using Qertiva, you (“you”, “the customer”, “the issuer”) agree to these Terms of Service and our Privacy Policy. If you use Qertiva on behalf of an organisation, you confirm you are authorised to bind that organisation, and “you” includes that organisation."],
  ["2. The service",
    "Qertiva provides a self-serve platform through which organisations can:",
    ["design certificates using ready-made templates or a template builder, or upload their own blank certificate template;",
      "upload recipient lists in CSV/Excel format (up to 10,000 recipients per batch);",
      "generate bulk certificate PDFs, each carrying a unique QR code and code number;",
      "deliver certificates digitally, including by download and, where enabled, email or WhatsApp;",
      "verify certificates by QR scan or code lookup on a public verification page;",
      "view scan, delivery and usage reports;",
      "use Print Desk to obtain print-ready files."],
    "We may add, change or discontinue features. Material reductions to a feature you have paid for will be notified in advance where reasonably possible. Beta or experimental features are provided “as is” and may change or be withdrawn."],
  ["3. Accounts",
    "3.1 You must provide accurate, complete account and organisation details and keep them updated. Accounts registered with false, misleading or another party’s details may be suspended or closed without notice.",
    `3.2 You are responsible for keeping your login credentials confidential and for all activity under your account, whether or not authorised by you, until you notify us of unauthorised use. Notify us immediately at ${SUPPORT_EMAIL} if you suspect unauthorised access.`,
    "3.3 One account per organisation unless we agree otherwise in writing. You may not sell, rent, share or transfer your account or credits to another party.",
    "3.4 We may require email and/or phone verification and apply automated abuse controls (including limits on sign-ups, disposable-email blocking and review of shared or suspicious accounts) to protect the platform and the free allowance."],
  ["4. Free allowance",
    `4.1 Each organisation receives ${FREE_CERTIFICATES} free certificates every year, with QR verification included. The year begins on the date your first free certificate is generated and resets on each anniversary.`,
    "4.2 The free allowance is per organisation, not per person, branch, email address or account. Creating multiple accounts, using alternate identities, or any other method to obtain additional free allowances is a material breach of these Terms. We may merge, suspend or close such accounts, withdraw excess free certificates, and mark affected certificates accordingly.",
    "4.3 Free certificates carry the same lifetime QR verification as paid certificates (§6). Free credits have no monetary value, are not transferable, cannot be exchanged for cash or paid credits, and unused free allowance does not roll over beyond the yearly reset described above.",
    "4.4 We may change the free allowance for future years with notice; certificates already issued keep their verification as described in §6."],
  ["5. Your content, your responsibility",
    "5.1 “Your content” means templates, logos, signatures, recipient names and data, and any other material you upload or generate through Qertiva. Your content remains yours.",
    `5.2 You grant ${BUSINESS_NAME} a non-exclusive, royalty-free licence to host, copy, process and display your content only as needed to provide the service — generating, delivering and verifying your certificates and operating reports and support.`,
    "5.3 You confirm and warrant that:",
    ["you have the right and authority to issue every certificate you generate, and to use the names, logos, signatures, seals and templates you upload;",
      "you have a lawful basis, including any consent required by law, to provide recipient personal data to Qertiva and to have it displayed on certificates and verification pages as configured by you;",
      "your certificates are truthful and not fraudulent, misleading, or issued to impersonate another institution, qualification or authority."],
    "5.4 You are solely responsible for checking recipient names, spellings, dates, course/award details and all certificate content before generation and delivery. Qertiva does not verify the truth of certificates you issue; verification confirms only that a certificate matches our record of what you issued.",
    "5.5 You must not use Qertiva to issue certificates for unlawful purposes, to facilitate fraud, or in violation of any law or third-party right. If we reasonably believe certificates were issued fraudulently, without authority, or in breach of these Terms, we may, without prior notice where urgency requires: suspend or close your account, revoke or mark affected certificates (their verification pages will show current status), withhold delivery, and disclose relevant information to affected parties, payment providers or authorities where required or reasonably necessary. We will notify you of action taken unless prohibited by law or the notice would defeat a fraud investigation.",
    `5.6 You agree to indemnify and hold harmless ${BUSINESS_NAME}, its proprietor/partners/directors, employees and agents from claims, losses, damages, liabilities and reasonable legal costs arising from your content, your certificates, your breach of these Terms, or your violation of any law or third-party right.`],
  ["6. QR verification and validity",
    "6.1 Every certificate generated on Qertiva, free or paid, carries a unique QR code and code number. QR verification is provided for the lifetime of the certificate, for as long as Qertiva operates, at no additional or renewal fee. There is no yearly rent on issued certificates.",
    "6.2 Scanning the QR code or entering the code number shows the recipient name, issuer, issue date, code number, current status, and only the additional fields you chose to publish. Verification is free and requires no account.",
    "6.3 By default, certificates do not expire. You may optionally set a validity/expiry period for certificates that should expire (for example compliance or safety training). After an issuer-set expiry, the record remains and a scan shows that validity has ended. You may revoke, expire and reissue certificates from your dashboard; the original code always shows current status.",
    "6.4 “Lifetime” means the operating life of the Qertiva service. If we ever discontinue Qertiva, we will give reasonable advance notice and provide account holders a data export of their certificate records so verification history is not lost without warning. We do not guarantee verification after the service is discontinued following such notice and export.",
    "6.5 Verification availability depends on internet connectivity and third-party infrastructure. We work to keep verification continuously available but do not guarantee uninterrupted access; temporary unavailability does not invalidate a certificate."],
  ["7. Credits, pricing and payment",
    "7.1 One credit generates one certificate. Credits are consumed at generation, whether or not you download or deliver the resulting certificates.",
    "7.2 Current pricing: Starter ₹999 for 100 certificates · Growth ₹3,999 for 500 · Institute ₹11,999 for 2,000 · Enterprise (10,000+) at custom pricing. Launch offer: 50% off Starter, Growth and Institute from 19 January to 18 February 2027; Enterprise custom pricing is excluded from the launch offer. We may change pricing for future purchases at any time; changes do not affect credits already purchased.",
    "7.3 No GST is charged. The price shown is the total payable. Receipts are payment receipts, not GST tax invoices, so no input tax credit is available on them.",
    "7.4 The total payable, including all charges, is displayed before payment. Payments are processed by Razorpay through the methods shown at checkout (UPI, cards, netbanking and others). We do not collect or store your card, UPI PIN or netbanking credentials.",
    "7.5 Credits are added to your account after successful payment confirmation from Razorpay. If payment succeeds but credits are not added, contact support with your payment reference; we will add the credits or refund you, as set out in the Refund Policy.",
    "7.6 If a pricing or technical error results in an incorrect charge or credit grant, we may correct the error, cancel the affected order before credits are used, and refund any amount wrongly charged. Credits obtained through error, fraud or chargeback abuse may be withdrawn.",
    "7.7 Purchased credits do not expire while your account remains active and in good standing, unless a validity period is stated at purchase. Credits are not transferable between accounts and have no cash value except as provided in the Refund Policy.",
    "7.8 If a payment is reversed, charged back or found fraudulent, we may suspend the account, withdraw corresponding credits, and revoke certificates generated from them until the amount is repaid."],
  ["8. Delivery and Print Desk",
    "8.1 Certificates are delivered digitally. Delivery by email or WhatsApp depends on correct recipient contact details provided by you and on third-party networks; we show delivery status where available but do not guarantee delivery to an incorrect, inactive or blocked address/number. WhatsApp delivery is subject to recipient consent and Meta’s policies; recipients may opt out (for example by replying STOP), after which we will not message them for you.",
    "8.2 Print Desk provides print-ready files based on artwork and data you supply and approve. You are responsible for proof approval. Colour output may vary by printer and paper; we are not responsible for printing done by third parties from our files. Physical printing or shipping, if offered, will be described at order time with separate charges and timelines."],
  ["9. Acceptable use",
    "You must not: (a) attempt to gain unauthorised access to Qertiva or other accounts; (b) probe, scan or test vulnerabilities except with our written permission; (c) interfere with or overload the service, including automated scraping of verification pages; (d) upload malware or harmful code; (e) reverse-engineer the platform except where law permits; (f) use Qertiva to send spam or unsolicited bulk messages unrelated to certificate delivery; or (g) resell or white-label the service without our written agreement. Breach may result in immediate suspension or termination."],
  ["10. Intellectual property",
    `Qertiva, the Finder Q logo, our templates, software, design and documentation are the property of ${BUSINESS_NAME} or its licensors. These Terms grant you a limited, non-exclusive, non-transferable right to use the service for your organisation’s certificate issuance. Templates we provide may be used for certificates you issue through Qertiva; you may not extract, resell or redistribute our template library as a standalone product. Feedback you provide may be used by us without obligation or compensation.`],
  ["11. Availability, warranties and liability",
    "11.1 We aim for high availability and take reasonable care in operating Qertiva, including security controls. Except as expressly stated, the service is provided “as is” and “as available”, without warranties of fitness for a particular purpose, uninterrupted operation, or that verification will be accepted by any particular employer, institution or authority.",
    `11.2 To the maximum extent permitted by law, ${BUSINESS_NAME} is not liable for indirect, incidental, consequential or punitive damages, or loss of profits, revenue, goodwill or data, arising from use of the service.`,
    "11.3 To the maximum extent permitted by law, our total aggregate liability arising out of or in connection with the service is limited to the total fees you paid us in the three (3) months immediately preceding the event giving rise to the claim. For free-tier use, our liability is limited to ₹1,000.",
    "11.4 Nothing in these Terms excludes or limits liability that cannot be excluded or limited under applicable Indian law, including liability for fraud or wilful misconduct.",
    "11.5 You are responsible for keeping your own copies of recipient lists, templates and generated certificates. We are not your archive of record except for verification records described in §6."],
  ["12. Suspension and termination",
    "12.1 We may suspend or terminate your account, with or without notice depending on severity, if you breach these Terms, abuse the free allowance, create legal, security or fraud risk, fail to pay amounts due, or as required by law or a payment provider.",
    `12.2 You may close your account at any time by writing to ${SUPPORT_EMAIL}. Before closure, export your records; closure ends dashboard access. Subject to §6.4, we keep the verification record of certificates you issued, so their codes keep working, unless the law requires erasure.`,
    "12.3 Sections that by nature should survive termination (including §§5.6, 6.4, 7.8, 10, 11 and 14) survive."],
  ["13. Changes to these Terms",
    "We may update these Terms. Material changes will be notified by email or in-product notice before they take effect, with the updated version posted on this page and its effective date revised. Continued use after the effective date constitutes acceptance. If you do not agree, stop using the service and close your account; refunds, if any, follow the Refund Policy."],
  ["14. Governing law and disputes",
    "These Terms are governed by the laws of India. Subject to any non-excludable consumer rights, courts at Munger, Bihar have exclusive jurisdiction over disputes arising from these Terms or the service. Before filing proceedings, both parties will attempt in good faith to resolve the dispute through our grievance process (§15) for at least 30 days, except where urgent injunctive relief is required."],
  ["15. Grievances and contact",
    `Questions or complaints: ${support}.`,
    `Grievance Officer: ${officer}. We acknowledge grievances within 48 hours and aim to resolve them within one month.`],
];

const privacy: Section[] = [
  ["1. Who we are",
    `Qertiva is operated by ${BUSINESS_NAME}, a proprietorship concern, ${BUSINESS_ADDRESS}. We act as the data fiduciary for account and platform data, and process certificate/recipient data on behalf of the issuing organisation that uploaded it.`,
    `Privacy/support contact: ${support}`,
    `Grievance Officer: ${officer}`,
    "We acknowledge grievances within 48 hours and aim to resolve them within one month, and in any case within the period required by applicable law."],
  ["2. Personal data we collect and why",
    <Table caption="Personal data we collect and why" head={["Category", "Examples", "Purpose"]} rows={[
      ["Account data", "Name, email, phone, organisation name, login credentials (passwords stored hashed)", "Create and secure your account; provide the service and support; prevent free-tier and platform abuse"],
      ["Certificate data you upload", "Recipient names and spreadsheet fields, templates, logos, signatures, issue dates", "Generate, deliver and verify certificates exactly as you configure them"],
      ["Payment data", "Amount, plan/credits, payment status, receipt details, Razorpay payment reference. We never collect or store card numbers, CVV, UPI PIN or netbanking passwords", "Process payments, add credits, issue receipts, handle refunds and chargebacks, meet tax/accounting duties"],
      ["Verification and scan data", "Certificate code scanned, time, status displayed, approximate device/browser information", "Operate public verification, provide scan reports to issuers, detect fraud and abuse"],
      ["Delivery data", "Recipient email/phone supplied by the issuer, delivery and bounce status, opt-outs (e.g. WhatsApp STOP)", "Deliver certificates, show delivery outcomes, honour opt-outs, avoid repeat messages to bounced addresses"],
      ["Support data", "Messages, attachments and call notes you share with us", "Respond to queries, resolve disputes, improve support quality"],
      ["Technical and analytics data", "IP address, device/browser type, pages and features used, cookies", "Security, debugging, understanding usage, improving the service"],
    ]} />,
    "We collect only data needed for these purposes. Where we ask for consent (for example optional marketing messages), you may withdraw it as easily as you gave it, without affecting processing already done or processing required to provide the service or meet legal duties."],
  ["3. Public verification — important",
    "Scanning a certificate QR code or entering its code number displays the recipient name, issuer name, issue date, code number and current status (valid, validity ended where the issuer set an expiry, revoked, replaced, or not recognised), plus only the additional fields the issuer chose to publish. Other spreadsheet columns are not displayed.",
    "Issuing organisations must not place sensitive personal data (such as Aadhaar numbers, financial details or health information) on certificates or in published fields. Recipients who believe a certificate about them is wrong should first contact the issuing organisation; we will assist and act on the issuer’s instructions or as required by law."],
  ["4. How we share data",
    "We do not sell personal data. We share it only:",
    ["with service providers (processors) needed to run Qertiva — cloud hosting and database, email delivery, WhatsApp messaging through Meta, and Razorpay for payments — under contracts requiring them to process data only on our instructions and protect it appropriately;",
      "with the issuing organisation, for data relating to its certificates and recipients;",
      "where required by law, court order, or lawful request of a government authority;",
      `to protect the rights, safety and property of ${BUSINESS_NAME}, our users or the public, including fraud prevention and enforcement of our Terms;`,
      "in connection with a merger, acquisition or transfer of the business, with notice to affected account holders."]],
  ["5. Retention",
    ["Verification records are retained for the lifetime of the certificate while Qertiva operates, so QR verification keeps working, unless the law requires erasure. If the issuer revokes a certificate, the record stays and a scan shows that it was revoked.",
      "Account data is retained while your account is active and for a reasonable period after closure for dispute, fraud-prevention and legal purposes.",
      "Payment, receipt and tax records are retained as required by Indian tax and accounting law.",
      "Support and delivery records are retained for as long as needed to resolve the matter and demonstrate compliance, then deleted or anonymised."],
    "When data is no longer needed, we delete or anonymise it using reasonable measures."],
  ["6. Your rights",
    "Subject to applicable law, including the Digital Personal Data Protection Act, 2023, you may:",
    ["request a summary of your personal data we process and the identities of processors with whom it was shared;",
      "request correction, completion or updating of inaccurate or incomplete data;",
      "request erasure of your personal data, noting that we keep the verification record of an issued certificate unless the law requires its erasure, and that we may retain data where law requires;",
      "withdraw consent where processing is based on consent;",
      "nominate another person to exercise your rights in the event of death or incapacity;",
      "raise a grievance with our Grievance Officer (details in §1)."],
    `To exercise rights, write to ${SUPPORT_EMAIL} with enough detail to identify your account. We may verify your identity before acting. Certificate recipients: the issuing organisation controls your certificate data, so we will ordinarily direct your request to them and assist as required. If you are not satisfied with our response, you may complain to the Data Protection Board of India.`],
  ["7. Security",
    "We use reasonable technical and organisational measures, including encrypted transport (HTTPS), hashed passwords, access controls and abuse controls. No internet service can guarantee absolute security. Keep your credentials confidential and notify us promptly of suspected unauthorised access. If a personal-data breach occurs, we will notify affected users and authorities as required by applicable law."],
  ["8. Cookies and analytics",
    "We use essential cookies to keep you signed in and operate the service, and limited analytics to understand usage and improve Qertiva. You may block non-essential cookies in your browser; some features may not work without essential cookies. We do not use cookies to sell personal data."],
  ["9. Children",
    "Qertiva accounts are intended for organisations and adults acting on their behalf. Where certificates relate to minors, the issuing organisation is responsible for having appropriate authority and any required parental/guardian consent before uploading the minor’s data."],
  ["10. International processing",
    "Our service providers may process data on servers located in India or other countries. Where data is transferred outside India, we take reasonable steps to ensure it remains protected consistent with this Policy and applicable law."],
  ["11. Changes to this Policy",
    "Material changes will be notified by email or in-product notice before they take effect, and the current version will always be posted on this page with its effective date."],
];

const refunds: Section[] = [
  ["1. Unused credits — 7-day refund",
    "You may request a full refund of a credit purchase within 7 days of purchase if no certificates were generated using credits from that purchase."],
  ["2. Partly used purchases",
    "Once certificates are generated, the credits consumed are non-refundable, because the service has been delivered. Unused credits from a partly used purchase may be refunded pro-rata if requested within the same 7-day window, calculated at the price actually paid per credit for that purchase (including any launch-offer discount). After 7 days, unused credits remain available in your account for future use and are not refundable, except under §§3–4."],
  ["3. Payment taken, credits not added",
    `If your payment succeeds but credits are not added to your account, contact ${SUPPORT_EMAIL} with your payment reference. We will add the credits promptly or, at your choice, refund the payment in full. This section is not limited by the 7-day window.`],
  ["4. Service failure",
    "If, due to our fault, generated certificates cannot be downloaded or verification is unavailable for a prolonged period and we cannot restore the service within a reasonable time, you may choose re-issue/extension of affected functionality or a refund of the credits affected. Minor or temporary interruptions, issues caused by your data, templates, devices, internet connection, or third-party networks are not service failures under this section."],
  ["5. What is not refundable",
    ["Credits already consumed to generate certificates, except under §4.",
      "Free-tier certificates or free allowance (no monetary value; not transferable or exchangeable).",
      "Purchases where certificates were generated with incorrect names/details supplied by you; you can correct the name and other details on a certificate up to 3 times without using credits, and a certificate for a different person is by reissue using credits, unless the error was ours.",
      "Accounts suspended or closed for breach of Terms, free-tier abuse or fraud, in respect of credits obtained or used in connection with that breach, to the extent permitted by law.",
      "Enterprise/custom orders after work has begun, except as agreed in writing for that order."]],
  ["6. Launch-offer purchases",
    "Launch-offer purchases follow this Policy. Refunds are of the amount actually paid, not the undiscounted price."],
  ["7. Chargebacks and reversed payments",
    "If a payment is charged back or reversed after credits were used, we may suspend the account, withdraw corresponding credits and revoke certificates generated from them until the amount is repaid, as stated in the Terms. Please contact us first — most issues can be resolved faster than through a chargeback."],
  ["8. How to request a refund",
    `Email ${SUPPORT_EMAIL} from your account email with: organisation name, order/payment reference, purchase date, amount, and reason. We acknowledge within 48 hours and will confirm approval or explain refusal with reasons.`],
  ["9. How and when refunds are paid",
    "Approved refunds are paid to the original payment method via Razorpay within 7–10 business days of approval. Additional time taken by your bank, card issuer or UPI provider to credit your account is outside our control. We do not pay refunds in cash or to a different account, except where the original method is unavailable and identity is verified."],
  ["10. Cancelling and closing your account",
    `Credit packs are one-time purchases; there is nothing recurring to cancel. You may close your account at any time by writing to ${SUPPORT_EMAIL}. Request any eligible unused-credit refund before closure; closure does not create a refund right for consumed credits. Before closing, export your records, as dashboard access ends on closure.`],
  ["11. Contact and grievances",
    `Support: ${support}.`,
    `Grievance Officer: ${officer}. We acknowledge grievances within 48 hours and aim to resolve them within one month.`],
];

const about: Section[] = [
  ["What we do", "Qertiva helps institutes, training centres and event organisers issue certificates in bulk. You bring a design and a list of names. Every certificate gets its own QR code and code number, and anyone can check it without an account."],
  ["Who runs it", `Qertiva is a product of ${BUSINESS_NAME}, a proprietorship concern based in Munger, Bihar.`, BUSINESS_ADDRESS],
  ["Contact", support],
];

const contact: Section[] = [
  ["Support", support, "For a payment question, include the payment ID from your receipt. For a certificate, include its code number."],
  ["Grievance Officer", officer, "We acknowledge grievances within 48 hours and aim to resolve them within one month."],
  ["Address", `${BUSINESS_NAME}, ${BUSINESS_ADDRESS}`],
];

const legal: { path: string; label: string; description: string; intro: string; content: Section[] }[] = [
  { path: "/terms", label: "Terms of Service", description: "The terms for using Qertiva to design, issue and verify certificates, including credits, verification, your responsibilities and ours.", intro: dates.replace("31 December 2026", "1 January 2027"), content: terms },
  { path: "/privacy", label: "Privacy Policy", description: "What personal data Qertiva collects from account holders, certificate recipients and visitors, why, who handles it, and your rights.", intro: dates, content: privacy },
  { path: "/refunds", label: "Refund and Cancellation Policy", description: "Which Qertiva payments can be refunded, the 7-day window, how to ask, and how long the money takes to arrive.",
    intro: `${dates} This Policy forms part of our Terms of Service. Qertiva sells digital credits for certificate generation; there is no physical shipment for credit packs, and no subscription to cancel unless a plan expressly states otherwise.`, content: refunds },
  { path: "/about", label: "About Qertiva", description: "Qertiva issues bulk certificates that anyone can verify with a QR code. Who runs it and where it is based.", intro: "Certificates that prove themselves.", content: about },
  { path: "/contact", label: "Contact us", description: "How to reach Qertiva support and the Grievance Officer by email, phone or post.", intro: "Write or call about your account, a payment or a certificate.", content: contact },
];

const legalPages: SitePage[] = legal.map(({ path, label, description, intro, content }) => ({
  path, title: label.includes("Qertiva") ? label : `${label} | Qertiva`, description, draft: !POLICIES_APPROVED, crumbs: [{ name: label, path }],
  body: <>
    <Intro mark="Qertiva" title={label}><p>{intro}</p></Intro>
    {sections(content)}
    <Related title="See also" links={legal.filter((other) => other.path !== path)} />
  </>,
}));

export default legalPages;
