import { useEffect, useState } from "react";
import { keepPreviousData, useQuery, type UseQueryResult } from "@tanstack/react-query";
import Papa from "papaparse";
import { useSearchParams } from "react-router-dom";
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
import { useFeatures } from "@/lib/features";
import { cohortColumns, cohortNote, comparisons, groupColumns, journeySteps, journeyTables, monthName, percent, reportCsvRows, type Benchmark as BenchmarkResult, type Cohort, type Group, type Introductions, type Journey, type Sharer } from "@/lib/journey";
import { formatRupees } from "@/lib/pricing";
import { errorMessage } from "@/lib/utils";
import { languages, type LanguageCode } from "../../supabase/functions/_shared/languages.ts";

const number = (value: number) => value.toLocaleString("en-IN");
const selectStyle = "h-11 max-w-56 rounded-lg border bg-card px-3 text-sm";
const fileLanguages = languages.filter(({ signedOff }) => signedOff);
const log = (organizationId: string, event: string) => { void supabase.rpc("log_report_event", { _organization_id: organizationId, _event: event }).then(() => {}); };

/** From issue to admission: three numbers first, then where they come from. */
export default function CertificateReport({ organizationId, issuer }: { organizationId: string; issuer: string }) {
  const features = useFeatures();
  const [filters, setFilters] = useState({ batch: "", course: "", branch: "", template: "", from: "", to: "" });
  const [fee, setFee] = useState("");
  const [fileLanguage, setFileLanguage] = useState<LanguageCode>("en");
  const [by, setBy] = useState<keyof typeof comparisons>("batch");
  // Everything on the page follows the same choices, so the parts add up to each other.
  const certificates = { _organization_id: organizationId, _batch_id: filters.batch || undefined, _course: filters.course || undefined, _branch: filters.branch || undefined,
    _template_id: filters.template || undefined, _from: filters.from || undefined, _to: filters.to || undefined };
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
      const { data, error } = await supabase.rpc("get_certificate_journey", certificates).abortSignal(signal);
      if (error) throw error;
      return data as unknown as Journey;
    },
  });
  useEffect(() => log(organizationId, "analytics_viewed"), [organizationId]);
  const [params] = useSearchParams();
  const email = params.get("email");
  useEffect(() => { if (email) void supabase.rpc("open_report_email", { _id: email }).then(() => {}); }, [email]); // came from the monthly email
  const journey = report.data;
  const full = Boolean(journey?.full);
  const sharers = useQuery({
    queryKey: ["top-sharers", organizationId, filters], enabled: full,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_top_sharers", certificates);
      if (error) throw error;
      return data as Sharer[];
    },
  });
  const comparing = full && Boolean(features.comparisons);
  const groups = useQuery({
    queryKey: ["compare", organizationId, by, filters], enabled: comparing,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("compare_certificates", { ...certificates, _by: by });
      if (error) throw error;
      return data as unknown as Group[];
    },
  });
  const cohorts = useQuery({
    queryKey: ["cohorts", organizationId], enabled: comparing,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_cohorts", { _organization_id: organizationId });
      if (error) throw error;
      return data as unknown as Cohort[];
    },
  });
  const benchmark = useQuery({
    queryKey: ["benchmark", organizationId], retry: false, enabled: comparing,
    queryFn: async () => (await supabase.rpc("get_benchmark", { _organization_id: organizationId })).data as unknown as BenchmarkResult | null,
  });
  const loading = [report, sharers, groups, cohorts, benchmark].some(({ isFetching }) => isFetching);
  const nameOf = (list: { id: string; name: string }[] | undefined, id: string) => list?.find((item) => item.id === id)?.name ?? "";
  const chosen = ([["Batch", nameOf(choices.data?.batches, filters.batch)], ["Course", filters.course], ["Branch", filters.branch], ["Template", nameOf(choices.data?.templates, filters.template)],
    ["Issued from", filters.from], ["Issued until", filters.to]] as [string, string][]).filter(([, value]) => value);

  const three = !journey ? [] : journey.full
    ? [["Scans", journey.scans], ["Enquiries", journey.leads], ["Admissions", journey.admitted]] as const
    : [["Issued", journey.issued], ["Scans", journey.scans], ["Shares", journey.shares]] as const;

  return (
    <div className="space-y-7">
      {report.isError ? <p role="alert" className="workspace-panel p-4 text-sm">{errorMessage(report.error, "Could not load the report.")} <Button variant="outline" size="sm" onClick={() => void report.refetch()}>Try again</Button></p>
        : !journey ? <p role="status" className="workspace-panel p-4 text-sm text-muted-foreground">Loading the report…</p> : (
          <dl className="workspace-panel grid grid-cols-3 gap-4 p-4 sm:p-6" aria-label="Your certificates in short">
            {three.map(([label, value]) => <div key={label}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="text-3xl font-extrabold sm:text-4xl">{number(value)}</dd></div>)}
          </dl>
        )}
      {journey && !journey.full && <><p className="text-sm text-muted-foreground">A scan is one opened result on the verification page. A share is one press of a share button; we cannot see whether it was posted.</p><IntroductionCount organizationId={organizationId} /><GrowthNote /></>}
      {journey?.full && (
        <>
          <div role="group" aria-label="Choose certificates" className="flex flex-wrap items-end gap-3">
            <select aria-label="Batch" className={selectStyle} value={filters.batch} onChange={set("batch")}><option value="">All batches</option>{choices.data?.batches.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>
            {journey.courses.length > 0 && <select aria-label="Course" className={selectStyle} value={filters.course} onChange={set("course")}><option value="">All courses</option>{journey.courses.map((course) => <option key={course}>{course}</option>)}</select>}
            {journey.branches.length > 0 && <select aria-label="Branch" className={selectStyle} value={filters.branch} onChange={set("branch")}><option value="">All branches</option>{journey.branches.map((branch) => <option key={branch}>{branch}</option>)}</select>}
            <select aria-label="Template" className={selectStyle} value={filters.template} onChange={set("template")}><option value="">All templates</option>{choices.data?.templates.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>
            <div className="space-y-1"><Label htmlFor="report-from">Issued from</Label><Input id="report-from" type="date" className="w-40 bg-card" value={filters.from} max={filters.to || undefined} onChange={set("from")} /></div>
            <div className="space-y-1"><Label htmlFor="report-to">Issued until</Label><Input id="report-to" type="date" className="w-40 bg-card" value={filters.to} min={filters.from || undefined} onChange={set("to")} /></div>
            {fileLanguages.length > 1 && <select aria-label="Language of the saved file" className={selectStyle} value={fileLanguage} onChange={(event) => setFileLanguage(event.target.value as LanguageCode)}>
              {fileLanguages.map(({ code, nativeName }) => <option key={code} value={code}>{nativeName}</option>)}</select>}
            <Button variant="outline" disabled={loading} onClick={() => {
              const rows = reportCsvRows({ journey, chosen, sharers: sharers.data ?? [], compared: groups.data && { by, groups: groups.data }, cohorts: cohorts.data ?? [], benchmark: benchmark.data, language: fileLanguage });
              saveCertificateFile(new Blob(["\ufeff", Papa.unparse(rows, { escapeFormulae: true })], { type: "text/csv;charset=utf-8" }), "certificate-report.csv");
              log(organizationId, "analytics_exported");
            }}><Download /> Save as CSV</Button>
          </div>
          <JourneyPanel journey={journey} fee={fee} onFee={setFee} />
          <Tables journey={journey} />
          <Months months={journey.months} />
          <TopSharers sharers={sharers.data ?? []} issuer={issuer} />
          {comparing && <Compare organizationId={organizationId} by={by} onBy={setBy} groups={groups} />}
          {comparing && <Cohorts cohorts={cohorts.data ?? []} />}
          {benchmark.data && <Benchmark organizationId={organizationId} data={benchmark.data} />}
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

/** Free and Starter only, because only their certificates show Qertiva's card. */
function IntroductionCount({ organizationId }: { organizationId: string }) {
  const { data } = useQuery({
    queryKey: ["introductions", organizationId], retry: false,
    queryFn: async () => (await supabase.rpc("get_introductions", { _organization_id: organizationId })).data as unknown as Introductions | null,
  });
  if (!data?.shown) return null;
  return (
    <section aria-labelledby="introductions-heading" className="workspace-panel space-y-3 p-4 sm:p-5">
      <div>
        <h2 id="introductions-heading" className="font-bold">Introductions to Qertiva</h2>
        <p className="text-sm text-muted-foreground">Under a result, your plan shows a card from Qertiva. These are totals for all your certificates. We do not tell you who anyone was.</p>
      </div>
      <dl className="grid grid-cols-3 gap-4 text-sm">
        {[["Card seen", number(data.shown)], ["Button pressed", number(data.pressed)], ["Joined Qertiva", data.joined === null ? "Fewer than 3" : number(data.joined)]]
          .map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="font-semibold">{value}</dd></div>)}
      </dl>
    </section>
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
    ["Visitors", "Many repeat scans can mean one employer or one keen student. Ask who.", tables.visitors],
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

const numberCell = "py-2 pl-3 text-right tabular-nums";

function Months({ months }: { months: Full["months"] }) {
  if (!months.length) return null;
  return (
    <section aria-labelledby="months-heading" className="workspace-panel space-y-3 p-4 sm:p-5">
      <div><h2 id="months-heading" className="text-xl font-extrabold">Month by month</h2><p className="text-sm text-muted-foreground">Plan your next offer for the month when people look.</p></div>
      <table className="w-full text-sm">
        <thead className="text-xs text-muted-foreground"><tr><th scope="col" className="py-2 text-left">Month</th>{["Scans", "Shares", "Enquiries"].map((name) => <th key={name} scope="col" className="py-2 pl-3 text-right">{name}</th>)}</tr></thead>
        <tbody className="divide-y">{months.map(({ month, checks, shares, leads }) => (
          <tr key={month}><th scope="row" className="py-2 text-left font-medium">{monthName(month)}</th>{[checks, shares, leads].map((value, index) => <td key={index} className={numberCell}>{number(value)}</td>)}</tr>
        ))}</tbody>
      </table>
    </section>
  );
}

function TopSharers({ sharers, issuer }: { sharers: Sharer[]; issuer: string }) {
  const contacts = useQuery({
    queryKey: ["sharer-contacts", sharers.map(({ id }) => id)], enabled: sharers.length > 0,
    queryFn: async () => (await supabase.from("certificates").select("id, recipient_phone, recipient_email").in("id", sharers.map(({ id }) => id))).data ?? [],
  });
  if (!sharers.length) return null;

  function write(sharer: Sharer, ask: boolean) {
    const row = { ...sharer, ...contacts.data?.find(({ id }) => id === sharer.id) };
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
        {sharers.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0"><p className="break-words font-semibold">{row.recipient_name}</p>
              <p className="text-xs text-muted-foreground">Shared {number(row.shares)}, scanned {number(row.checks)}, enquiries {number(row.leads)}</p></div>
            <div className="flex gap-1"><Button variant="outline" size="sm" aria-label={`Thank ${row.recipient_name}`} onClick={() => write(row, false)}>Thank</Button>
              <Button variant="ghost" size="sm" aria-label={`Ask ${row.recipient_name} to tell a friend`} onClick={() => write(row, true)}>Ask to tell a friend</Button></div>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">Opens WhatsApp or your email with a message you can change. Nothing is sent until you send it.</p>
    </section>
  );
}

function Compare({ organizationId, by, onBy, groups }: { organizationId: string; by: keyof typeof comparisons; onBy: (by: keyof typeof comparisons) => void; groups: Pick<UseQueryResult<Group[]>, "data" | "error" | "isError"> }) {
  useEffect(() => log(organizationId, "comparison_viewed"), [organizationId, by]);
  return (
    <section aria-labelledby="compare-heading" className="workspace-panel space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 id="compare-heading" className="text-xl font-extrabold">Compare</h2><p className="text-sm text-muted-foreground">Repeat what the best one did.</p></div>
        <select aria-label="Compare by" className={selectStyle} value={by} onChange={(event) => onBy(event.target.value as keyof typeof comparisons)}>
          {Object.entries(comparisons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      {groups.isError ? <p role="alert" className="text-sm">{errorMessage(groups.error, "Could not compare these.")}</p> : !groups.data ? <p role="status" className="text-sm text-muted-foreground">Loading…</p> : (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Comparison table">
          <table className="w-full min-w-[56rem] text-sm">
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

/** Each month gets the same 30 days, so an old month has no head start over a new one. */
function Cohorts({ cohorts }: { cohorts: Cohort[] }) {
  if (!cohorts.length) return null;
  return (
    <section aria-labelledby="cohorts-heading" className="workspace-panel space-y-3 p-4 sm:p-5">
      <div><h2 id="cohorts-heading" className="text-xl font-extrabold">Is each month better than the last?</h2><p className="text-sm text-muted-foreground">What happened within 30 days of each certificate being issued. If a month did better, repeat what you changed. This covers all your online certificates, whatever you chose above.</p></div>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Months after 30 days">
        <table className="w-full min-w-[32rem] text-sm">
          <thead className="text-xs text-muted-foreground"><tr><th scope="col" className="py-2 text-left">Issued in</th><th scope="col" className="py-2 pl-3 text-right">Issued</th>{Object.values(cohortColumns).map((name) => <th key={name} scope="col" className="py-2 pl-3 text-right">{name}</th>)}</tr></thead>
          <tbody className="divide-y">{cohorts.map((cohort) => (
            <tr key={cohort.month}><th scope="row" className="py-2 text-left font-medium">{monthName(cohort.month)}</th><td className={numberCell}>{number(cohort.issued)}</td>
              {cohort.state !== "ready" ? <td colSpan={4} className="py-2 pl-3 text-right text-muted-foreground">{cohortNote[cohort.state]}</td>
                : (Object.keys(cohortColumns) as (keyof typeof cohortColumns)[]).map((key) => <td key={key} className={numberCell}>{number(cohort[key])}{key !== "leads" && <span className="text-muted-foreground"> ({percent(cohort[key] / cohort.issued)})</span>}</td>)}</tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  );
}

/** Shown only when enough similar issuers exist. The number needed is Qertiva's to set. */
function Benchmark({ organizationId, data }: { organizationId: string; data: BenchmarkResult }) {
  useEffect(() => log(organizationId, "benchmark_viewed"), [organizationId]);
  return (
    <section aria-labelledby="benchmark-heading" className="workspace-panel space-y-2 p-4 text-sm sm:p-5">
      <h2 id="benchmark-heading" className="text-xl font-extrabold">Issuers of your size</h2>
      <p>Shared: you {percent(data.mine.shared)}, the middle issuer {percent(data.shared)}.</p>
      <p>Scanned: you {percent(data.mine.checked)}, the middle issuer {percent(data.checked)}.</p>
      <p className="text-xs text-muted-foreground">From {number(data.organizations)} other issuers in the last 12 months. No issuer is named, and yours is not named to them.</p>
    </section>
  );
}
