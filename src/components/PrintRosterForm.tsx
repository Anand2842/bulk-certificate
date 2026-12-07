import { useMemo, useState } from "react";
import CSVUpload from "@/components/dashboard/CSVUpload";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { matchPrintColumn, validatePrintRoster } from "@/lib/print-roster";
import { PRINT_SERVER_BATCH_LIMIT } from "@/lib/print-limits";
import type { Attendee } from "@/lib/print-types";

const selectClass = "min-h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

export function PrintRosterForm({ disabled, merge, onSave }: {
  disabled?: boolean;
  merge: boolean;
  onSave: (attendees: Attendee[]) => Promise<void>;
}) {
  const [sheet, setSheet] = useState<{ headers: string[]; rows: Record<string, string>[]; filename: string } | null>(null);
  const [columns, setColumns] = useState({ id: "", name: "", email: "" });
  const checks = useMemo(() => validatePrintRoster(sheet?.rows ?? [], columns), [sheet, columns]);
  const tooMany = (sheet?.rows.length ?? 0) > PRINT_SERVER_BATCH_LIMIT;
  return (
    <div className="space-y-4">
      <CSVUpload uploadedFile={sheet ? { name: sheet.filename, rows: sheet.rows.length } : null}
        onDataParsed={(headers, rows, filename) => {
          setSheet({ headers, rows, filename });
          setColumns({ id: matchPrintColumn(headers, "id"), name: matchPrintColumn(headers, "name"), email: matchPrintColumn(headers, "email") });
        }} />
      {sheet && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {(["id", "name", "email"] as const).map((field) => (
              <Label key={field} className="space-y-2">
                <span>{field === "id" ? "Attendee ID" : field === "name" ? "Printed name" : "Email to validate (optional)"}</span>
                <select value={columns[field]} className={selectClass} disabled={disabled}
                  onChange={(event) => setColumns({ ...columns, [field]: event.target.value })}>
                  <option value="">{field === "email" ? "Skip" : "Choose column"}</option>
                  {sheet.headers.map((header) => <option key={header}>{header}</option>)}
                </select>
              </Label>
            ))}
          </div>
          {tooMany && <p role="alert" className="text-sm text-destructive">Use a spreadsheet with up to 10,000 attendees.</p>}
          {!!checks.issues.length && (
            <div role="alert" className="rounded-lg border border-destructive/30 p-3 text-sm">
              <p className="font-semibold">{checks.issues.length} rows need attention. Fix the sheet and upload it again.</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {checks.issues.slice(0, 10).map(({ row, message }) => <li key={row}>Data row {row} — {message}</li>)}
              </ul>
            </div>
          )}
          <Button type="button" disabled={disabled || tooMany || !columns.id || !columns.name || columns.id === columns.name
            || !!checks.issues.length || !checks.attendees.length} onClick={() => void onSave(checks.attendees)}>
            {merge ? "Apply additions and corrections" : "Save roster"} ({checks.attendees.length})
          </Button>
        </>
      )}
    </div>
  );
}

