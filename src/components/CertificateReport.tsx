import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Papa from "papaparse";
import { Download } from "lucide-react";
import { GrowthNote } from "@/components/GrowthNote";
import { copyText } from "@/components/LinkedInShare";
import MonthlyReport from "@/components/MonthlyReport";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import VerificationFunnel from "@/components/VerificationFunnel";
import { supabase } from "@/integrations/supabase/client";
import { saveCertificateFile } from "@/lib/certificate-download";
import { indiaDay, useFeatures } from "@/lib/features";
import { journeyCsvRows, journeySteps, journeyTables, type Journey } from "@/lib/journey";
import { formatRupees } from "@/lib/pricing";
import { errorMessage } from "@/lib/utils";

const number = (value: number) => value.toLocaleString("en-IN");
const percent = (value: number) => `${(value * 100).toLocaleString("en-IN", { maximumFractionDigits: 1 })}%`;
const selectStyle = "h-11 max-w-56 rounded-lg border bg-card px-3 text-sm";
const log = (organizationId: string, event: string) => { void supabase.rpc("log_report_event", { _organization_id: organizationId, _event: event }).then(() => {}); };

/** From issue to admission: three numbers first, then where they come from. */
export default function CertificateReport({ organizationId, issuer }: { organizationId: string; issuer: string }) {
  const features = useFeatures();
  const [filters, setFilters] = useState({ batch: "", course: "", template: "", from: "", to: "" });
  const [fee, setFee] = useState("");
  const set = (key: keyof typeof filters) => (event: { target: { value: string } }) => setFilters((current) => ({ ...current, [key]: event.target.value }));
  const choices = useQuery({
    queryKey: ["report-choices", organizationId],
    queryFn: async () => {
      const [batches, templates] = await Promise.all((["certificate_batches", "templates"] as const).map((table) =>
        supabase.from(table).select("id, name").eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(200)));
      return { batches: batches.data ?? [], templates: templates.data ?? [] };
    },
  });
  const report = useQuery({
    queryKey: ["certificate-journey", organizationId, filters],
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("get_certificate_journey", {
        _organization_id: organizationId, _batch_id: filters.batch || undefined, _course: filters.course || undefined, _template_id: filters.template || undefined,
        _from: filters.from || undefined, _to: filters.to || undefined,
      }).abortSignal(signal);
      if (error) throw error;
      return data as unknown as Journey;
    },
  });
  useEffect(() => log(organizationId, "analytics_viewed"), [organizationId]);
  const journey = report.data;

  const three = !journey ? [] : journey.full
    ? [["Checks", journey.scans], ["Enquiries", journey.leads], ["Admissions", journey.admitted]] as const
    : [["Issued", journey.issued], ["Checks", journey.scans]] as const;

  return (
    <div className="space-y-7">
      {report.isError ? <p role="alert" className="workspace-panel p-4 text-sm">{errorMessage(report.error, "Could not load the report.")} <Button variant="outline" size="sm" onClick={() => void report.refetch()}>Try again</Button></p>
        : !journey ? <p role="status" className="workspace-panel p-4 text-sm text-muted-foreground">Loading the report…</p> : (
          <dl className="workspace-panel grid grid-cols-3 gap-4 p-4 sm:p-6" aria-label="Your certificates in short">
            {three.map(([label, value]) => <div key={label}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="text-3xl font-extrabold sm:text-4xl">{number(value)}</dd></div>)}
          </dl>
        )}
      {journey && !journey.full && <GrowthNote />}
      {journey?.full && (
        <>
          <div role="group" aria-label="Choose certificates" className="flex flex-wrap items-end gap-3">
            <select aria-label="Batch" className={selectStyle} value={filters.batch} onChange={set("batch")}><option value="">All batches</option>{choices.data?.batches.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>
            {journey.courses.length > 0 && <select aria-label="Course" className={selectStyle} value={filters.course} onChange={set("course")}><option value="">All courses</option>{journey.courses.map((course) => <option key={course}>{course}</option>)}</select>}
            <select aria-label="Template" className={selectStyle} value={filters.template} onChange={set("template")}><option value="">All templates</option>{choices.data?.templates.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>
            <div className="space-y-1"><Label htmlFor="report-from">Issued from</Label><Input id="report-from" type="date" className="w-40 bg-card" value={filters.from} max={filters.to || undefined} onChange={set("from")} /></div>
            <div className="space-y-1"><Label htmlFor="report-to">Issued until</Label><Input id="report-to" type="date" className="w-40 bg-card" value={filters.to} min={filters.from || undefined} onChange={set("to")} /></div>
            <Button variant="outline" onClick={() => {
              saveCertificateFile(new Blob(["\ufeff", Papa.unparse(journeyCsvRows(journey), { escapeFormulae: true })], { type: "text/csv;charset=utf-8" }), "certificate-report.csv");
              log(organizationId, "analytics_exported");
            }}><Download /> Save as CSV</Button>
          </div>
          <JourneyPanel journey={journey} fee={fee} onFee={setFee} />
          <Tables journey={journey} />
          <TopSharers organizationId={organizationId} issuer={issuer} from={filters.from} to={filters.to} />
          {features.comparisons && <Compare organizationId={organizationId} from={filters.from} to={filters.to} />}
          {features.comparisons && <Benchmark organizationId={organizationId} />}
          <VerificationFunnel organizationId={organizationId} />
          <MonthlyReport organizationId={organizationId} />
        </>
      )}
    </div>
  );
}

/** One bar for each row, all in one colour: length is the only thing that means anything. The number is always written beside it. */
function Bars({ rows, most }: { rows: { name: string; value: number; note?: string }[]; most?: number }) {
  const longest = most ?? Math.max(1, ...rows.map(({ value }) => value));
  return (
    <table className="w-full text-sm">
      <tbody>
        {rows.map(({ name, value, note }) => (
          <tr key={name} title={`${name}: ${number(value)}${note ? `, ${note}` : ""}`}>
            <th scope="row" className="w-[38%] break-words py-1.5 pr-3 text-left font-medium">{name}</th>
            <td aria-hidden="true" className="py-1.5"><div className="h-3 rounded-r bg-primary" style={{ width: `${Math.min(100, value / longest * 100)}%`, minWidth: value ? 2 : 0 }} /></td>
            <td className="w-16 py-1.5 pl-3 text-right font-semibold tabular-nums">{number(value)}</td>
            {note !== undefined && <td className="w-20 py-1.5 pl-3 text-right tabular-nums text-muted-foreground">{note}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type Full = Extract<Journey, { full: true }>;

function JourneyPanel({ journey, fee, onFee }: { journey: Full; fee: string; onFee: (fee: string) => void }) {
  const steps = journeySteps(journey);
  return (
    <section aria-labelledby="journey-heading" className="workspace-panel space-y-4 p-4 sm:p-5">
      <div>
        <h2 id="journey-heading" className="text-xl font-extrabold">From certificate to admission</h2>
        <p className="text-sm text-muted-foreground">Look for the step that loses the most people, and work on that one. The last column is the share of the step above it.</p>
      </div>
      <Bars most={Math.max(1, journey.issued, journey.leads)} rows={steps.map(({ name, count, rate }) => ({ name, value: count, note: rate === null ? "" : percent(rate) }))} />
      <p className="text-xs text-muted-foreground">A printed certificate can be checked without being opened or shared online, so a step can be larger than the one above it. Then no share is shown.</p>
      <div className="flex flex-wrap items-end gap-3 border-t pt-4">
        <div className="space-y-1"><Label htmlFor="course-fee">Your course fee, in rupees</Label><Input id="course-fee" type="number" min={0} className="w-40" value={fee} onChange={(event) => onFee(event.target.value)} /></div>
        {Number(fee) > 0 && <p className="pb-2 text-sm">{number(journey.admitted)} admissions × {formatRupees(Number(fee) * 100)} = <strong>{formatRupees(Math.round(journey.admitted * Number(fee) * 100))}</strong></p>}
      </div>
    </section>
  );
}

function Tables({ journey }: { journey: Full }) {
  const tables = journeyTables(journey);
  const panels: [string, string, [string, number][]][] = [
    ["How people check", "If many type the code, print the QR code larger.", tables.kinds],
    ["Visitors", "Many repeat checks can mean one employer or one keen student. Ask who.", tables.visitors],
    ["Devices", "Your offer is seen mostly on the first device here. Check that its page opens well there.", tables.devices],
    ["Time of day", "Call and message people when they are already looking.", tables.hours],
    ["Places", "Run your next batch, or your advert, where people are checking.", tables.places],
    ["Shared on", "Ask your next batch to share where the last one did.", tables.platforms],
    ["Emails", "If many do not arrive, correct the addresses in Batches.", tables.emails],
    ["“Issue certificates like this”", "Shown when none of your offers fits. Make an offer to use this space yourself.", tables.introductions],
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {panels.filter(([, , rows]) => rows.length).map(([title, action, rows]) => (
        <section key={title} aria-label={title} className="workspace-panel min-w-0 space-y-3 p-4 sm:p-5">
          <div><h3 className="font-bold">{title}</h3><p className="text-sm text-muted-foreground">{action}</p></div>
          <Bars rows={rows.map(([name, value]) => ({ name, value }))} />
        </section>
      ))}
    </div>
  );
}

function TopSharers({ organizationId, issuer, from, to }: { organizationId: string; issuer: string; from: string; to: string }) {
  const sharers = useQuery({
    queryKey: ["top-sharers", organizationId, from, to],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_top_sharers", { _organization_id: organizationId, _from: from || undefined, _to: to || undefined });
      if (error) throw error;
      if (!data.length) return [];
      const { data: contacts } = await supabase.from("certificates").select("id, recipient_phone, recipient_email").in("id", data.map(({ id }) => id));
      return data.map((row) => ({ ...row, ...contacts?.find(({ id }) => id === row.id) }));
    },
  });
  if (!sharers.data?.length) return null;

  function write(row: NonNullable<typeof sharers.data>[number], ask: boolean) {
    const course = row.course ? ` ${row.course}` : "";
    const text = ask ? `Hello ${row.recipient_name}, thank you for sharing your${course} certificate. If a friend would like to join us, please send them our way. ${issuer}`
      : `Hello ${row.recipient_name}, thank you for sharing your${course} certificate. ${issuer}`;
    const phone = row.recipient_phone?.replace(/\D/g, "");
    if (phone && phone.length >= 10) window.open(`https://wa.me/${phone.length === 10 ? `91${phone}` : phone}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
    else if (row.recipient_email) window.location.href = `mailto:${encodeURIComponent(row.recipient_email)}?subject=${encodeURIComponent(`Thank you from ${issuer}`)}&body=${encodeURIComponent(text)}`;
    else void copyText("Message", text);
  }

  return (
    <section aria-labelledby="sharers-heading" className="workspace-panel space-y-3 p-4 sm:p-5">
      <div><h2 id="sharers-heading" className="text-xl font-extrabold">People who bring you visitors</h2><p className="text-sm text-muted-foreground">Thank them. They are the ones most likely to send a friend.</p></div>
      <ul className="divide-y text-sm">
        {sharers.data.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0"><p className="break-words font-semibold">{row.recipient_name}</p>
              <p className="text-xs text-muted-foreground">Shared {number(row.shares)}, checked {number(row.checks)}, enquiries {number(row.leads)}</p></div>
            <div className="flex gap-1"><Button variant="outline" size="sm" aria-label={`Thank ${row.recipient_name}`} onClick={() => write(row, false)}>Thank</Button>
              <Button variant="ghost" size="sm" aria-label={`Ask ${row.recipient_name} to tell a friend`} onClick={() => write(row, true)}>Ask to tell a friend</Button></div>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">Opens WhatsApp or your email with a message you can change. Nothing is sent until you send it.</p>
    </section>
  );
}

type Group = Record<"issued" | "shared" | "checked" | "scans" | "leads" | "admitted", number> & { name: string };
const groupColumns = { issued: "Issued", shared: "Shared", checked: "Checked", scans: "Checks", leads: "Enquiries", admitted: "Admitted" } as const;

function Compare({ organizationId, from, to }: { organizationId: string; from: string; to: string }) {
  const [by, setBy] = useState("batch");
  const groups = useQuery({
    queryKey: ["compare", organizationId, by, from, to],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("compare_certificates", { _organization_id: organizationId, _by: by, _from: from || undefined, _to: to || undefined });
      if (error) throw error;
      return data as unknown as Group[];
    },
  });
  useEffect(() => log(organizationId, "comparison_viewed"), [organizationId, by]);
  return (
    <section aria-labelledby="compare-heading" className="workspace-panel space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 id="compare-heading" className="text-xl font-extrabold">Compare</h2><p className="text-sm text-muted-foreground">Repeat what the best one did.</p></div>
        <select aria-label="Compare by" className={selectStyle} value={by} onChange={(event) => setBy(event.target.value)}>
          {[["batch", "Batches"], ["course", "Courses"], ["template", "Templates"], ["month", "Months"], ["branch", "Branches"]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      {groups.isError ? <p role="alert" className="text-sm">{errorMessage(groups.error, "Could not compare these.")}</p> : !groups.data ? <p role="status" className="text-sm text-muted-foreground">Loading…</p> : (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Comparison table">
          <table className="w-full min-w-[40rem] text-sm">
            <thead className="text-xs text-muted-foreground"><tr><th scope="col" className="py-2 text-left">Name</th>{Object.values(groupColumns).map((name) => <th key={name} scope="col" className="py-2 pl-3 text-right">{name}</th>)}</tr></thead>
            <tbody className="divide-y">{groups.data.map((group, index) => (
              <tr key={index}><th scope="row" className="break-words py-2 text-left font-medium">{group.name}</th>
                {(Object.keys(groupColumns) as (keyof typeof groupColumns)[]).map((key) => <td key={key} className="py-2 pl-3 text-right tabular-nums">{number(group[key])}{(key === "shared" || key === "checked") && group.issued > 0 && <span className="text-muted-foreground"> ({percent(group[key] / group.issued)})</span>}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {by === "branch" && <p className="text-xs text-muted-foreground">Add a Branch or Centre column to your spreadsheet when you issue certificates.</p>}
    </section>
  );
}

/** Shown only when enough similar issuers exist. The number needed is Qertiva's to set. */
function Benchmark({ organizationId }: { organizationId: string }) {
  const { data } = useQuery({
    queryKey: ["benchmark", organizationId], retry: false,
    queryFn: async () => {
      const others = (await supabase.rpc("get_benchmark", { _organization_id: organizationId })).data as unknown as { organizations: number; shared: number; checked: number } | null;
      if (!others) return null;
      // The same twelve months for both sides.
      const mine = (await supabase.rpc("get_certificate_journey", { _organization_id: organizationId, _from: indiaDay(-365) })).data as unknown as Full | null;
      return mine?.issued ? { ...others, mine } : null;
    },
  });
  useEffect(() => { if (data) log(organizationId, "benchmark_viewed"); }, [data, organizationId]);
  if (!data) return null;
  return (
    <section aria-labelledby="benchmark-heading" className="workspace-panel space-y-2 p-4 text-sm sm:p-5">
      <h2 id="benchmark-heading" className="text-xl font-extrabold">Issuers of your size</h2>
      <p>Shared: you {percent(data.mine.shared / data.mine.issued)}, the middle issuer {percent(data.shared)}.</p>
      <p>Checked: you {percent(data.mine.checked / data.mine.issued)}, the middle issuer {percent(data.checked)}.</p>
      <p className="text-xs text-muted-foreground">From {number(data.organizations)} other issuers in the last 12 months. No issuer is named, and yours is not named to them.</p>
    </section>
  );
}
