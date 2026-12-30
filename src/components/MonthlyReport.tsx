import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Papa from "papaparse";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { saveCertificateFile } from "@/lib/certificate-download";
import { errorMessage } from "@/lib/utils";

const columns = {
  issued: "Issued", emails_delivered: "Emails delivered", emails_not_delivered: "Emails not delivered", scans: "Scans",
  certificates_scanned: "Certificates scanned", opened: "Opened by recipients", downloads: "Downloads", shares: "Shares", link_clicks: "Link clicks",
};
type Column = keyof typeof columns;
type Row = { name: string } & Record<Column, number>;
const keys = Object.keys(columns) as Column[];
const thisMonth = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit" }).format(new Date());

/** What happened in one month, batch by batch. Growth plan upwards. */
export default function MonthlyReport({ organizationId }: { organizationId: string }) {
  const [month, setMonth] = useState(thisMonth);
  const report = useQuery({
    queryKey: ["monthly-report", organizationId, month],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_monthly_report", { _organization_id: organizationId, _month: `${month}-01` });
      if (error) throw error;
      return (data as unknown as { batches: Row[] }).batches;
    },
  });
  const rows = report.data ?? [];
  const total = Object.fromEntries(keys.map((key) => [key, rows.reduce((sum, row) => sum + row[key], 0)])) as Record<Column, number>;

  function save() {
    // A batch can be named "=1+1", so formulas are escaped before a spreadsheet opens the file.
    const csv = Papa.unparse([["Batch", ...Object.values(columns)], ...[...rows, { name: "Total", ...total }].map((row) => [row.name, ...keys.map((key) => row[key])])],
      { escapeFormulae: true });
    saveCertificateFile(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }), `report-${month}.csv`);
  }

  return (
    <section aria-labelledby="monthly-report" className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="monthly-report" className="text-xl font-extrabold sm:text-2xl">Monthly report</h2>
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor="report-month">Month</Label>
          <Input id="report-month" type="month" className="w-44 bg-card" value={month} max={thisMonth()} onChange={(event) => { if (event.target.value) setMonth(event.target.value); }} />
          <Button variant="outline" disabled={!rows.length} onClick={save}><Download /> Save as CSV</Button>
        </div>
      </div>
      {report.isPending ? <p role="status" className="workspace-panel p-4 text-sm text-muted-foreground">Loading the report…</p>
        : report.isError ? <p role="alert" className="workspace-panel p-4 text-sm text-destructive">{errorMessage(report.error, "Could not load the report.")}</p>
        : !rows.length ? <p className="workspace-panel p-4 text-sm text-muted-foreground">Nothing happened in this month.</p> : (
          <div className="workspace-panel overflow-x-auto p-4 sm:p-5" tabIndex={0} role="region" aria-label="Monthly report table">
            <table className="w-full min-w-[56rem] text-sm">
              <thead className="text-xs text-muted-foreground"><tr><th scope="col" className="py-2 text-left">Batch</th>{keys.map((key) => <th key={key} scope="col" className="py-2 pl-3 text-right">{columns[key]}</th>)}</tr></thead>
              <tbody className="divide-y">{rows.map((row, index) => (
                <tr key={index}><th scope="row" className="break-words py-2 text-left font-medium">{row.name}</th>{keys.map((key) => <td key={key} className="py-2 pl-3 text-right tabular-nums">{row[key].toLocaleString("en-IN")}</td>)}</tr>
              ))}</tbody>
              <tfoot className="border-t-2 font-bold"><tr><th scope="row" className="py-2 text-left">Total</th>{keys.map((key) => <td key={key} className="py-2 pl-3 text-right tabular-nums">{total[key].toLocaleString("en-IN")}</td>)}</tr></tfoot>
            </table>
          </div>
        )}
      <p className="text-xs text-muted-foreground">A month runs from midnight to midnight, India time.</p>
    </section>
  );
}
