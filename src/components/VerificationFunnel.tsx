import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import Papa from "papaparse";
import { Download } from "lucide-react";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { saveCertificateFile } from "@/lib/certificate-download";

const ranges = [7, 30, 90] as const;
const number = new Intl.NumberFormat("en-IN");
const ratio = new Intl.NumberFormat("en-IN", { maximumSignificantDigits: 3 });
const shortDay = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const fullDay = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const dateAtUtcMidnight = (day: string) => new Date(day + "T00:00:00Z");

const chartConfig = {
  scans: { label: "Scans", color: "hsl(var(--primary))" },
  cta_clicks: { label: "CTA clicks", color: "hsl(var(--foreground))" },
} satisfies ChartConfig;

type EventCounts = { scans: number; cta_clicks: number };
type RankedItem = EventCounts & { id: string };
type FunnelReport = EventCounts & {
  start_day: string;
  end_day: string;
  clicks_per_scan: number | null;
  distinct_certificates_scanned: number;
  daily: (EventCounts & { day: string })[];
  top_certificates: RankedItem[];
  top_batches: RankedItem[];
};

function Rankings({ title, type, items }: {
  title: string;
  type: "certificates" | "batches";
  items: RankedItem[];
}) {
  const label = type === "certificates" ? "Certificate" : "Batch";
  return (
    <section className="workspace-panel min-w-0 p-4 sm:p-5" aria-label={title}>
      <h3 className="font-bold">{title}</h3>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">No {label.toLowerCase()} activity in this range.</p>
      ) : (
        <table className="mt-2 w-full table-fixed text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="py-2 text-left font-semibold">{label}</th>
              <th scope="col" className="w-[20%] py-2 text-right font-semibold">Scans</th>
              <th scope="col" className="w-[27%] py-2 text-right font-semibold">CTA clicks</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {items.map((item) => (
              <tr key={item.id} className="border-t">
                <th scope="row" className="break-all py-2 pr-1 text-left font-medium">
                  <Link to={`/dashboard?view=${type}&ref=${item.id}`} title={item.id}
                    aria-label={`View ${label.toLowerCase()} ${item.id}`}
                    className="inline-block rounded-sm text-primary underline underline-offset-2">
                    {item.id.slice(0, 8)}…{item.id.slice(-4)}
                  </Link>
                </th>
                <td className="break-words py-2 text-right tabular-nums">{number.format(item.scans)}</td>
                <td className="break-words py-2 text-right tabular-nums">{number.format(item.cta_clicks)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export default function VerificationFunnel({ organizationId }: { organizationId: string }) {
  const [days, setDays] = useState<(typeof ranges)[number]>(30);
  const funnel = useQuery({
    queryKey: ["verification-funnel", organizationId, days],
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("get_verification_funnel", { _organization_id: organizationId, _days: days })
        .abortSignal(signal);
      if (error) throw error;
      if (!data) throw new Error("Verification report unavailable.");
      return data as unknown as FunnelReport;
    },
  });
  const report = funnel.data;

  function save({ scans, cta_clicks, clicks_per_scan, distinct_certificates_scanned, daily, top_certificates, top_batches }: FunnelReport) {
    const csv = Papa.unparse([["Section", "Item", "Scans", "CTA clicks"],
      ["Total", `Last ${days} days`, scans, cta_clicks],
      ["Clicks per scan", "", clicks_per_scan === null ? "" : ratio.format(clicks_per_scan), ""], ["Distinct certificates scanned", "", distinct_certificates_scanned, ""],
      ...daily.map((item) => ["Day, India time", item.day, item.scans, item.cta_clicks]),
      ...top_certificates.map((item) => ["Top certificates", item.id, item.scans, item.cta_clicks]),
      ...top_batches.map((item) => ["Top batches", item.id, item.scans, item.cta_clicks])]);
    saveCertificateFile(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }), `scans-last-${days}-days.csv`);
  }

  return (
    <section aria-labelledby="verification-funnel" className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="verification-funnel" className="text-xl font-extrabold sm:text-2xl">Verification analytics</h2>
          {report && !funnel.isError && (
            <p className="mt-1 text-sm text-muted-foreground">
              {shortDay.format(dateAtUtcMidnight(report.start_day))} – {fullDay.format(dateAtUtcMidnight(report.end_day))}, India time
            </p>
          )}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Label htmlFor="verification-funnel-range">Range</Label>
          <select id="verification-funnel-range" value={days} className="h-11 rounded-lg border bg-card px-3 text-sm"
            onChange={(event) => {
              const next = ranges.find((range) => String(range) === event.target.value);
              if (next) setDays(next);
            }}>
            {ranges.map((range) => <option key={range} value={range}>Last {range} days</option>)}
          </select>
          <Button variant="outline" disabled={!report || funnel.isFetching} onClick={() => report && save(report)}><Download /> Save as CSV</Button>
        </div>
      </div>
      {funnel.isPending ? (
        <p className="workspace-panel p-4 text-sm text-muted-foreground" role="status">Loading verification analytics…</p>
      ) : funnel.isError ? (
        <div role="alert" className="workspace-panel flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <span>Could not load verification analytics.</span>
          <Button variant="outline" onClick={() => void funnel.refetch()}>Try again</Button>
        </div>
      ) : report && (
        <>
          <dl className="workspace-panel grid grid-cols-2 gap-4 p-4 text-sm sm:grid-cols-4 sm:p-5" aria-label="Verification activity for this range">
            {[
              ["Scans", number.format(report.scans)],
              ["CTA clicks", number.format(report.cta_clicks)],
              ["Clicks per scan", report.clicks_per_scan === null ? "—" : ratio.format(report.clicks_per_scan)],
              ["Distinct certificates scanned", number.format(report.distinct_certificates_scanned)],
            ].map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="break-words text-xl font-extrabold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          {report.scans === 0 && report.cta_clicks === 0 ? (
            <p className="workspace-panel p-5 text-sm text-muted-foreground" role="status">No verification activity in this range.</p>
          ) : (
            <>
              <figure className="workspace-panel min-w-0 space-y-3 p-4 sm:p-5" aria-labelledby="verification-trend-caption">
                <figcaption id="verification-trend-caption" className="font-bold">Daily activity (India time)</figcaption>
                <ul aria-label="Chart series" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <li className="flex items-center gap-2"><span aria-hidden="true" className="w-5 border-t-2 border-primary" /> Scans</li>
                  <li className="flex items-center gap-2">
                    <span aria-hidden="true" className="w-5 border-t-2 border-dashed border-foreground" /> CTA clicks
                  </li>
                </ul>
                <ChartContainer config={chartConfig} className="h-60 w-full min-w-0 aspect-auto">
                  <LineChart accessibilityLayer data={report.daily} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                    <CartesianGrid vertical={false} />
                    <XAxis dataKey="day" axisLine={false} tickLine={false} minTickGap={22}
                      interval="preserveStartEnd" tickFormatter={(day: string) => shortDay.format(dateAtUtcMidnight(day))} />
                    <YAxis width={42} axisLine={false} tickLine={false} allowDecimals={false} domain={[0, "auto"]}
                      tickFormatter={(value: number) => number.format(value)} />
                    <ChartTooltip content={<ChartTooltipContent labelFormatter={(day) => fullDay.format(dateAtUtcMidnight(String(day)))} />} />
                    <Line dataKey="scans" type="linear" stroke="var(--color-scans)" strokeWidth={2} dot={false} isAnimationActive={false} />
                    <Line dataKey="cta_clicks" type="linear" stroke="var(--color-cta_clicks)" strokeWidth={2}
                      strokeDasharray="5 3" dot={false} isAnimationActive={false} />
                  </LineChart>
                </ChartContainer>
              </figure>
              <div className="grid min-w-0 gap-4 xl:grid-cols-2">
                <Rankings title="Top certificates" type="certificates" items={report.top_certificates} />
                <Rankings title="Top batches" type="batches" items={report.top_batches} />
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
