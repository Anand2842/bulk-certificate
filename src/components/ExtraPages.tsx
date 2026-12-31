import { useState } from "react";
import { Link } from "react-router-dom";
import { FilePlus2, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { CertificateData, GenerationConfig } from "@/lib/certificate-generator";
import type { RecipientRow } from "@/lib/certificate-issuance";
import { columnRoles, newPage, pageKinds, type ColumnRole, type PageDraft, type PageKind } from "@/lib/extra-pages";
import { errorMessage } from "@/lib/utils";
import { languages, type LanguageCode } from "@/lib/verify-languages";
import { issuingOrigin } from "@/lib/verify-link";

const kinds = Object.entries(pageKinds) as [PageKind, string][];
const headingLanguages = languages.filter(({ signedOff }) => signedOff);
const select = "h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm";

/** Adds pages behind every certificate in a batch and matches the spreadsheet's columns to them. */
export function ExtraPages({ pages, onChange, headers, rows, limit, problems }: {
  pages: PageDraft[]; onChange: (pages: PageDraft[]) => void; headers: string[]; rows: RecipientRow[]; limit: number; problems: Map<string, string[]>;
}) {
  const change = (id: string, values: Partial<PageDraft>) => onChange(pages.map((page) => page.id === id ? { ...page, ...values } : page));
  return (
    <fieldset className="space-y-4 border-t pt-4">
      <legend className="sr-only">Extra pages</legend>
      <div>
        <h3 className="text-lg font-bold">Extra pages</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Add a marksheet, a letter or a report behind each certificate, in the same PDF. The same QR code verifies all of it.
          {limit === 0 && <> This comes with the Growth plan. <Link to="/billing" className="font-semibold text-primary underline-offset-2 hover:underline">See plans</Link></>}
        </p>
      </div>
      {limit > 0 && (
        <p className="text-sm">Sample files:{" "}
          {kinds.map(([kind, name], index) => (
            <span key={kind}>{index > 0 && ", "}<a href={`/samples/${kind}.csv`} download className="font-semibold text-primary underline-offset-2 hover:underline">{name}</a></span>
          ))}
        </p>
      )}
      {pages.map((page, index) => (
        <section key={page.id} aria-label={`Extra page ${index + 1}`} className="space-y-4 rounded-xl border p-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-bold">Page {index + 2}: {pageKinds[page.kind]}</h4>
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(pages.filter(({ id }) => id !== page.id))}><Trash2 /> Remove</Button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2"><Label htmlFor={`${page.id}-title`}>Title</Label>
              <Input id={`${page.id}-title`} value={page.title} maxLength={80} onChange={(event) => change(page.id, { title: event.target.value })} /></div>
            <div className="space-y-2"><Label htmlFor={`${page.id}-signed`}>Signed by (optional)</Label>
              <Input id={`${page.id}-signed`} value={page.signedBy} maxLength={80} placeholder="Name and role" onChange={(event) => change(page.id, { signedBy: event.target.value })} /></div>
            {headingLanguages.length > 1 && (
              <div className="space-y-2"><Label htmlFor={`${page.id}-language`}>Headings</Label>
                <select id={`${page.id}-language`} className={select} value={page.language} onChange={(event) => change(page.id, { language: event.target.value as LanguageCode })}>
                  {headingLanguages.map(({ code, nativeName }) => <option key={code} value={code}>{code === "en" ? nativeName : `English and ${nativeName}`}</option>)}
                </select></div>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${page.id}-body`}>Text{page.kind === "marksheet" || page.kind === "assessment" ? " (optional)" : ""}</Label>
            <Textarea id={`${page.id}-body`} value={page.body} maxLength={2000} rows={page.body ? 5 : 2} aria-describedby={`${page.id}-body-help`}
              onChange={(event) => change(page.id, { body: event.target.value })} />
            <p id={`${page.id}-body-help`} className="text-xs text-muted-foreground">Put a column's heading in double brackets to fill it in for each person, such as {"{{Role}}"}. {"{{recipient_name}}"} and {"{{issuer}}"} always work.</p>
          </div>
          <details open={page.kind !== "internship"}>
            <summary className="cursor-pointer text-sm font-bold">Columns on this page</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {headers.map((header, column) => (
                <div key={header} className="grid grid-cols-2 items-center gap-2">
                  <Label htmlFor={`${page.id}-column-${column}`} className="break-words">{header}</Label>
                  <select id={`${page.id}-column-${column}`} className={select} value={page.roles[header] ?? "skip"}
                    onChange={(event) => change(page.id, { roles: { ...page.roles, [header]: event.target.value as ColumnRole } })}>
                    {Object.entries(columnRoles).map(([role, name]) => <option key={role} value={role}>{name}</option>)}
                  </select>
                </div>
              ))}
            </div>
          </details>
          {problems.get(page.id)?.map((problem) => <p key={problem} role="alert" className="text-sm text-destructive">{problem}</p>)}
        </section>
      ))}
      {limit > 0 && headers.length > 0 && (
        pages.length < limit ? (
          <div role="group" aria-label="Add a page" className="flex flex-wrap gap-2">
            {kinds.map(([kind, name]) => (
              <Button key={kind} type="button" variant="outline" size="sm" onClick={() => onChange([...pages, newPage(kind, headers, rows)])}><FilePlus2 /> {name}</Button>
            ))}
          </div>
        ) : <p className="text-sm text-muted-foreground">Your plan includes {limit === 1 ? "one extra page. The Institute plan includes ten." : `${limit} extra pages.`}</p>
      )}
    </fieldset>
  );
}

/** One recipient's finished PDF, every page, drawn by the same code that makes the real ones. */
export function PagesPreview({ config, data }: { config: GenerationConfig; data: Pick<CertificateData, "recipientName" | "recipientData"> }) {
  const [state, setState] = useState<{ pictures?: string[]; error?: string; busy?: boolean }>({});
  async function draw() {
    setState({ busy: true });
    try {
      const [{ prepareCertificateRenderer }, { drawPdf }] = await Promise.all([import("@/lib/certificate-generator"), import("@/lib/pdf-picture")]);
      const render = await prepareCertificateRenderer(config, issuingOrigin());
      const pdf = await render({ ...data, serialNumber: "QRT-2026-PREVIEW", verificationToken: "preview" });
      setState({ pictures: (await drawPdf(pdf, { all: true, side: 1400 })).map((canvas) => canvas.toDataURL("image/jpeg", 0.9)) });
    } catch (error) {
      setState({ error: errorMessage(error, "Could not draw the pages. Try again.") });
    }
  }
  return (
    <section aria-label="All pages" className="workspace-panel space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="font-extrabold">{(config.pages?.length ?? 0) + 1} pages</h3><p className="text-sm text-muted-foreground">Check one person's pages before you issue.</p></div>
        <Button type="button" variant="outline" disabled={state.busy} onClick={() => void draw()}>{state.busy && <Loader2 className="animate-spin" />} {state.pictures ? "Draw again" : `Preview ${data.recipientName}`}</Button>
      </div>
      {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      {state.pictures && (
        <div className="grid items-start gap-4 bg-muted p-3 sm:grid-cols-2">
          {state.pictures.map((picture, index) => <img key={index} src={picture} alt={`Page ${index + 1} for ${data.recipientName}`} className="w-full rounded-sm shadow-md" />)}
        </div>
      )}
    </section>
  );
}
