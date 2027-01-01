import { useState, type ReactNode } from "react";
import { certificateMessage } from "../../supabase/functions/certificate-email/message";
import { Brand } from "@/components/Brand";
import CertificatePreview from "@/components/CertificatePreview";
import { IssuerBrand } from "@/components/PublicLayout";
import { Introduction, OfferCard } from "@/components/ScanOffer";
import { useSampleQr } from "@/components/landing/use-sample-qr";
import { builtInIssuanceTemplate, certificateDesigns } from "@/lib/certificate-designs";
import { certificateEmailEnabled } from "@/lib/certificate-email";
import { useFeatures } from "@/lib/features";
import { hasGrowthPlan } from "@/lib/usage";
import { verifyText } from "@/lib/verify-languages";
import { ResultCard, VerifiedBy } from "@/pages/Verify";

const plans = [["free", "Free"], ["starter", "Starter"], ["growth", "Growth"], ["institute", "Institute"]] as const;
type Plan = (typeof plans)[number][0];

const issuer = "Sunrise Institute";
const code = "QRT-2026-SAMPLE";
const design = certificateDesigns[0];
const template = builtInIssuanceTemplate(design);
const certificate = {
  id: "sample", organization_id: "sample", serial_number: code, recipient_name: "Priya Sharma", recipient_data: {}, status: "active", issued_at: "2026-12-12T00:00:00+05:30",
};
const offer = {
  headline: "Advanced Data Analytics", line: "The next step after this course.", image_url: null, fee: null, starts_on: null, city: null, action: "form" as const, phone: null, url: null,
};

/** The pictures cannot be pressed or read aloud. The sentence above each one says the same in words. */
function Panel({ title, soon, words, children }: { title: string; soon?: boolean; words: string; children: ReactNode }) {
  return (
    <section className="min-w-0">
      <h4 className="font-bold">{title}{soon && <span className="font-medium text-primary"> (coming soon)</span>}</h4>
      <p className="mb-3 mt-1 text-sm text-muted-foreground">{words}</p>
      <div {...{ inert: "" }} className="overflow-hidden rounded-xl border bg-card">{children}</div>
    </section>
  );
}

/**
 * What each plan delivers, drawn by the code that delivers it: the certificate's renderer, the verification page's
 * own parts and the email's own message. Nothing here describes branding separately, so it cannot drift from the product.
 */
export default function BrandingPreview() {
  const [plan, setPlan] = useState<Plan>("free");
  const sampleQr = useSampleQr();
  const offers = useFeatures().scan_offers === true;
  const showQertiva = !hasGrowthPlan({ plan });
  const email = certificateMessage({
    id: "sample", email: "priya@example.com", reply_to: null, recipient_name: certificate.recipient_name, recipient_token: "sample", code,
    org_name: issuer, org_logo_url: null, color: null, show_qertiva: showQertiva,
  }, "certificates@example.com", "https://example.com");

  return (
    <div className="mt-5 rounded-[20px] border bg-background p-4 sm:p-6">
      <div role="group" aria-label="Plan" className="flex flex-wrap gap-2">
        {plans.map(([id, name]) => (
          <button key={id} type="button" aria-pressed={plan === id} onClick={() => setPlan(id)}
            className="min-h-11 rounded-full border-[1.5px] bg-card px-4 text-sm font-bold text-muted-foreground hover:border-foreground hover:text-foreground aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background">
            {name}
          </button>
        ))}
      </div>
      <div aria-live="polite" className="mt-6 grid items-start gap-8 lg:grid-cols-2">
        <div className="grid min-w-0 gap-8">
          <Panel title="Certificate PDF" words={showQertiva
            ? "The small print under the QR code says “Scan to verify · Qertiva”. Qertiva’s own designs carry its Q seal."
            : "The small print under the QR code says only “Scan to verify”. The Q seal comes off Qertiva’s own designs."}>
            <CertificatePreview template={template} fields={design.fields} recipientName={certificate.recipient_name} recipientData={design.sampleData}
              orgName={issuer} certificateId={code} qrDataUrl={sampleQr} showQertiva={showQertiva} />
          </Panel>
          <Panel title="Email to the recipient" soon={!certificateEmailEnabled} words={showQertiva
            ? "The sender’s name ends in “via Qertiva”, and the last line says who sent it."
            : "Only your name appears in the text. It is sent from a Qertiva address, and its links open on Qertiva’s web address."}>
            <p className="border-b px-4 py-3 text-sm"><strong>{email.from.match(/"(.*)"/)?.[1]}</strong><br />{email.subject}</p>
            {/* No scripts run in it. It is as tall as the email, because the last line is where Qertiva is named. */}
            <iframe title="Sample email" srcDoc={email.html} sandbox="allow-same-origin" className="h-[37rem] w-full" onLoad={({ currentTarget: frame }) => {
              const body = frame.contentDocument?.body;
              if (body?.scrollHeight) frame.style.height = `${body.scrollHeight}px`;
            }} />
          </Panel>
        </div>
        <div className="grid min-w-0 gap-8">
          <Panel title="Verification page" words={showQertiva
            ? "Qertiva’s logo is at the top, and its name is below the result."
            : "Your name replaces Qertiva’s logo, and nothing below the result names Qertiva. The page stays on Qertiva’s web address."}>
            <div className="flex min-h-16 items-center border-b px-5">{showQertiva ? <Brand /> : <IssuerBrand name={issuer} />}</div>
            <div className="space-y-5 p-5">
              <ResultCard certificate={certificate} displayName={issuer} language="en" />
              {showQertiva && <VerifiedBy text={verifyText("en")} />}
            </div>
          </Panel>
          {showQertiva ? (
            <Panel title="Under the result" soon={!offers} words={`A card about Qertiva, with a button to create a free account.${plan === "starter" ? " The offers add-on replaces it with an offer of your own." : ""}`}>
              <div className="p-5"><Introduction branded campaign="sample" /></div>
            </Panel>
          ) : (
            <>
              <Panel title="Under the result, with the offers add-on" soon={!offers} words="Your own offer, and nothing from Qertiva.">
                <div className="p-5"><OfferCard offer={offer} issuer={issuer} /></div>
              </Panel>
              <Panel title="Under the result, without the add-on" soon={!offers} words="A plain line that does not name Qertiva but links to its website. You can hide it.">
                <div className="p-5"><Introduction branded={false} campaign="sample" /></div>
              </Panel>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
