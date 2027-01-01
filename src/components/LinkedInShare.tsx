import { useState } from "react";
import { Copy, Linkedin, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";

export interface LinkedInCertificate {
  title?: string;
  issuer: string;
  issuedAt: string;
  code: string;
  link: string;
}

/** The values LinkedIn's "Add licence or certification" form asks for, in its order. */
export function linkedInFields({ title, issuer, issuedAt, code, link }: LinkedInCertificate): [string, string][] {
  return [
    ...(title ? [["Name", title] as [string, string]] : []),
    ["Issuing organisation", issuer],
    ["Issue date", new Date(issuedAt).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" })],
    ["Credential ID", code],
    ["Credential URL", link],
  ];
}

export const linkedInShareUrl = (link: string) => `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(link)}`;

/** The "Add to profile" link with every field in it, in case LinkedIn reads them again. */
export function linkedInProfileUrl({ title, issuer, issuedAt, code, link }: LinkedInCertificate) {
  const [year, month] = new Date(issuedAt).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).split("-");
  return `https://www.linkedin.com/profile/add?${new URLSearchParams({
    startTask: "CERTIFICATION_NAME", name: title || `Certificate from ${issuer}`, organizationName: issuer,
    issueYear: year, issueMonth: String(Number(month)), certUrl: link, certId: code,
  })}`;
}

export async function copyText(label: string, value: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast({ title: `${label} copied` });
  } catch {
    toast({ title: "Could not copy", description: "Select the text and copy it instead.", variant: "destructive" });
  }
}

export function LinkedInShare({ certificate }: { certificate: LinkedInCertificate }) {
  const [adding, setAdding] = useState(false);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" aria-expanded={adding} onClick={() => setAdding(!adding)}><Linkedin /> Add to LinkedIn profile</Button>
        <Button variant="outline" asChild>
          <a href={linkedInShareUrl(certificate.link)} target="_blank" rel="noopener noreferrer"><Share2 /> Share on LinkedIn</a>
        </Button>
        {"share" in navigator && (
          <Button variant="outline" onClick={() => {
            void navigator.share({ title: `Certificate from ${certificate.issuer}`, url: certificate.link }).catch(() => {});
          }}>More ways to share</Button>
        )}
      </div>
      {adding && <LinkedInDetails certificate={certificate} />}
    </div>
  );
}

/** LinkedIn’s help page says it no longer fills this form from a link, so the values are here to copy. */
export function LinkedInDetails({ certificate, onOpen }: { certificate: LinkedInCertificate; onOpen?: () => void }) {
  return (
    <div className="space-y-3 rounded-xl border p-4 text-left">
      <p className="text-sm text-muted-foreground">Open LinkedIn’s certification form, then copy these details into it.</p>
      <ul className="divide-y text-sm">
        {linkedInFields(certificate).map(([label, value]) => (
          <li key={label} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0"><span className="block text-xs text-muted-foreground">{label}</span><span className="select-all break-all font-medium">{value}</span></span>
            <Button size="icon" variant="ghost" aria-label={`Copy ${label.toLowerCase()}`} onClick={() => void copyText(label, value)}><Copy /></Button>
          </li>
        ))}
      </ul>
      <Button asChild><a href={linkedInProfileUrl(certificate)} target="_blank" rel="noopener noreferrer" onClick={() => onOpen?.()}>Open LinkedIn</a></Button>
    </div>
  );
}
