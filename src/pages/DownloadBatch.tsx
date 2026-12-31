import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Helmet } from "react-helmet-async";
import { useParams } from "react-router-dom";
import { Download, Loader2 } from "lucide-react";
import { IssuerBrand, PublicLayout } from "@/components/PublicLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import type { GenerationConfig } from "@/lib/certificate-generator";
import { certificatePdfSource, saveCertificatesZip, type CertificateRecord } from "@/lib/certificate-pdf-source";
import { count, longDate } from "@/lib/usage";
import { errorMessage } from "@/lib/utils";

type Details = { org_name: string; show_qertiva: boolean; needs_password: boolean; ends_at: string; batch: string | null; total: number | null };
type Page = { problem?: "ended" | "locked" | "password"; batch: string; total: number; designs: Record<string, GenerationConfig> | null; certificates: CertificateRecord[] };
const problems = { ended: "This link has ended. Ask the person who sent it for a new one.", locked: "Too many wrong passwords. Try again in 15 minutes.", password: "That password is not right." };

/** Where a download link leads. The certificates are drawn on the visitor's own device. */
const DownloadBatch = () => {
  const { token = "" } = useParams<{ token: string }>();
  const [password, setPassword] = useState("");
  const [progress, setProgress] = useState<string | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  const link = useQuery({
    queryKey: ["export-link", token],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_export_link", { _token: token });
      if (error) throw error;
      return data as unknown as Details | null;
    },
  });

  async function save(event: FormEvent) {
    event.preventDefault();
    setMessage(undefined);
    setFailed([]);
    setProgress("Preparing…");
    try {
      let designs: Page["designs"] = {};
      const draw = certificatePdfSource(async (_batch, template) => {
        const design = designs?.[template];
        if (!design) throw new Error("This certificate has no saved design.");
        return design;
      });
      const missing: string[] = [];
      let done = 0;
      for (let total = 1; done < total;) {
        const { data, error } = await supabase.rpc("open_export_link", { _token: token, _password: password || undefined, _skip: done });
        if (error) throw error;
        const page = data as unknown as Page;
        if (page.problem) throw new Error(problems[page.problem]);
        if (page.designs) designs = page.designs;
        if (!page.certificates.length) break;
        total = page.total;
        const before = done;
        const result = await saveCertificatesZip(page.certificates, page.batch, (at) => setProgress(`${before + at} of ${total}`), before + 1, { draw });
        missing.push(...result.failed.map(({ recipient_name }) => recipient_name));
        done += page.certificates.length;
      }
      setFailed(missing);
      setMessage(missing.length ? { text: `Not complete: ${missing.length} of ${done} could not be made. Try again.`, error: true } : { text: `Saved ${count(done)}.` });
    } catch (failure) {
      setMessage({ text: errorMessage(failure, "Could not download. Check your connection and try again."), error: true });
    } finally {
      setProgress(null);
    }
  }

  return (
    <PublicLayout brand={link.isPending ? <span /> : link.data?.show_qertiva === false ? <IssuerBrand name={link.data.org_name} /> : undefined}>
      <Helmet><title>Download certificates</title><meta name="robots" content="noindex" /><meta name="referrer" content="no-referrer" /></Helmet>
      {link.isPending ? <p role="status" className="text-sm text-muted-foreground">Opening…</p> : link.isError ? (
        <div className="space-y-3"><h1 className="text-3xl font-extrabold tracking-tight">Connection problem</h1><Button onClick={() => void link.refetch()}>Try again</Button></div>
      ) : !link.data ? (
        <div className="space-y-3"><h1 className="text-3xl font-extrabold tracking-tight">This link has ended</h1><p className="text-sm text-muted-foreground">Ask the person who sent it for a new one. The certificates themselves can still be checked.</p></div>
      ) : (
        <form className="space-y-4" onSubmit={(event) => void save(event)}>
          <h1 className="break-words text-3xl font-extrabold tracking-tight">{link.data.batch ?? "Certificates"} from {link.data.org_name}</h1>
          <p className="text-sm text-muted-foreground">{link.data.total !== null && `${count(link.data.total)}, as PDF files in a ZIP. `}The link works until {longDate(link.data.ends_at)}. Use the names only for the reason you were sent them.</p>
          {link.data.needs_password && <div className="space-y-1.5"><Label htmlFor="download-password">Password</Label><Input id="download-password" type="password" autoComplete="off" required value={password} onChange={(event) => setPassword(event.target.value)} /></div>}
          <Button type="submit" disabled={progress !== null}>{progress ? <Loader2 className="animate-spin" /> : <Download />} {progress ?? "Download"}</Button>
          {message && <p role={message.error ? "alert" : "status"} className={`text-sm ${message.error ? "text-destructive" : "font-semibold"}`}>{message.text}</p>}
          {failed.length > 0 && <p className="break-words text-sm">{failed.slice(0, 5).join(", ")}{failed.length > 5 && ` and ${failed.length - 5} more`}</p>}
        </form>
      )}
    </PublicLayout>
  );
};

export default DownloadBatch;
