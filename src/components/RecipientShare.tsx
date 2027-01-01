import { useEffect, useState } from "react";
import { Copy, Image as ImageIcon, Linkedin, Loader2 } from "lucide-react";
import { LinkedInDetails, copyText, type LinkedInCertificate } from "@/components/LinkedInShare";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { saveCertificateFile } from "@/lib/certificate-download";
import { createSharePicture, shareTargets, type SharePlatform } from "@/lib/recipient-share";
import { shareCaptions } from "@/lib/share-captions";

type Pictures = Record<"story" | "post", { file: File; url: string }>;

/** Every way a recipient can share their certificate. All of it uses the public verification link. */
export function RecipientShare({ token, certificate, makePdf, color, showQertiva, language, ownCaption }: {
  token: string; certificate: LinkedInCertificate & { title: string }; makePdf?: () => Promise<Uint8Array>; color?: string | null; showQertiva: boolean;
  language?: string | null; ownCaption?: string | null;
}) {
  const captions = shareCaptions({ title: certificate.title, issuer: certificate.issuer, language, own: ownCaption });
  const [caption, setCaption] = useState(captions[0].text);
  const [adding, setAdding] = useState(false);
  const [pictures, setPictures] = useState<Pictures>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const log = (platform: SharePlatform) => { void supabase.rpc("log_recipient_share", { _token: token, _platform: platform }).then(() => {}); };
  const canSharePictures = Boolean(pictures && navigator.canShare?.({ files: [pictures.post.file] }));

  useEffect(() => () => { if (pictures) Object.values(pictures).forEach(({ url }) => URL.revokeObjectURL(url)); }, [pictures]);

  async function makePictures() {
    setBusy(true);
    setError("");
    try {
      const [{ drawPdf }, pdf] = await Promise.all([import("@/lib/pdf-picture"), makePdf!()]);
      const [page] = await drawPdf(pdf);
      const details = { title: certificate.title, issuer: certificate.issuer, link: certificate.link, color, showQertiva, language };
      const [story, post] = await Promise.all((["story", "post"] as const).map(async (shape) => {
        const file = new File([await createSharePicture(shape, page, details)], `certificate-${shape}.png`, { type: "image/png" });
        return { file, url: URL.createObjectURL(file) };
      }));
      setPictures({ story, post });
    } catch {
      setError("Could not make the pictures. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  // Counted only when the phone says the picture was handed over.
  const sharePicture = (shape: keyof Pictures, platform: SharePlatform) =>
    navigator.share({ files: [pictures![shape].file], text: `${caption}\n${certificate.link}`.trim() }).then(() => log(platform)).catch(() => {});

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="share-caption">Your words</Label>
        {captions.length > 1 && (
          <div role="group" aria-label="Start from" className="flex flex-wrap gap-1">
            {captions.map(({ label, language: code, text }) => (
              <Button key={label} size="sm" variant={caption === text ? "secondary" : "ghost"} aria-pressed={caption === text} lang={code} className="h-auto max-w-full whitespace-normal py-1.5 text-left" onClick={() => setCaption(text)}>{label}</Button>
            ))}
          </div>
        )}
        <Textarea id="share-caption" value={caption} maxLength={600} rows={2} onChange={(event) => setCaption(event.target.value)} />
        <p className="text-xs text-muted-foreground">Change them before you post. LinkedIn and Facebook do not accept text from other sites, so your words are copied for you to paste there.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {shareTargets.map(({ platform, label, copies, href }) => (
          <Button key={platform} variant="outline" asChild>
            <a href={href(caption, certificate.link)} target="_blank" rel="noopener noreferrer"
              onClick={() => { if (copies) void copyText("Your words were", caption); log(platform); }}>{label}</a>
          </Button>
        ))}
        <Button variant="ghost" onClick={() => void copyText("Link", certificate.link)}><Copy /> Copy link</Button>
      </div>
      {makePdf && !pictures && (
        <Button variant="outline" disabled={busy} onClick={() => void makePictures()}>
          {busy ? <Loader2 className="animate-spin" /> : <ImageIcon />} {busy ? "Making pictures…" : "Make pictures to share"}
        </Button>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {pictures && (
        <div className="grid grid-cols-2 gap-3">
          {(["story", "post"] as const).map((shape) => (
            <figure key={shape} className="space-y-2 rounded-xl border p-3">
              <img src={pictures[shape].url} alt={`Your certificate as an Instagram ${shape}`} className="mx-auto h-48 rounded object-contain" />
              <figcaption className="text-xs font-semibold">Instagram {shape}</figcaption>
              <div className="flex flex-wrap gap-1">
                {canSharePictures && <Button size="sm" variant="outline" onClick={() => void sharePicture(shape, `instagram_${shape}`)}>Share</Button>}
                {canSharePictures && shape === "post" && <Button size="sm" variant="outline" onClick={() => void sharePicture(shape, "whatsapp")}>WhatsApp</Button>}
                <Button size="sm" variant="ghost" aria-label={`Save the ${shape} picture`} onClick={() => saveCertificateFile(pictures[shape].file, pictures[shape].file.name)}>Save</Button>
              </div>
            </figure>
          ))}
        </div>
      )}
      <Button variant="outline" aria-expanded={adding} onClick={() => setAdding(!adding)}><Linkedin /> Add to LinkedIn profile</Button>
      {adding && <LinkedInDetails certificate={certificate} onOpen={() => log("linkedin_profile")} />}
    </div>
  );
}
