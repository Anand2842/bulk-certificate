import { useEffect, useId, useRef, useState } from "react";
import Papa from "papaparse";
import { AlertCircle, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";

type Row = Record<string, string>;

interface CSVUploadProps {
  onDataParsed: (headers: string[], rows: Row[], filename: string) => void;
  uploadedFile: { name: string; rows: number } | null;
}

const hasValue = (cell: unknown) => String(cell ?? "").trim() !== "";

async function parseSpreadsheet(file: File): Promise<{ headers: string[]; rows: Row[] }> {
  if (file.name.toLowerCase().endsWith(".csv")) {
    const csv = Papa.parse<Row>(await file.text(), { header: true, skipEmptyLines: "greedy", transformHeader: (header) => header.trim() });
    const fatal = csv.errors.find(({ type, code }) => {
      if (code === "UndetectableDelimiter" && csv.meta.fields?.length === 1) return false;
      return type !== "FieldMismatch" || code === "TooManyFields";
    });
    if (fatal) throw new Error(fatal.code === "TooManyFields" ? `Data row ${(fatal.row ?? 0) + 1} has more values than column headings.` : fatal.message);
    if (Object.keys(csv.meta.renamedHeaders ?? {}).length) throw new Error("Give each column a unique heading in the first row.");
    return { headers: csv.meta.fields ?? [], rows: csv.data };
  }

  const XLSX = await import("xlsx");
  const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new Error("This spreadsheet has no sheets.");

  // Read displayed dates and identifiers, including leading zeros and merged titles.
  const allRows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, defval: "", raw: false });
  const firstRow = allRows.findIndex((row) => row.some(hasValue));
  const startsWithMergedTitle = sheet["!merges"]?.some((range) => range.s.r === firstRow && range.e.c > range.s.c);
  const headerIndex = startsWithMergedTitle
    ? allRows.findIndex((row, index) => index > firstRow && row.some(hasValue))
    : firstRow;
  const columns = (allRows[headerIndex] ?? [])
    .map((value, index) => ({ name: String(value ?? "").replace(/[\r\n]+/g, " ").trim(), index }))
    .filter(({ name }) => name.length > 0);

  return {
    headers: columns.map(({ name }) => name),
    rows: allRows.slice(headerIndex + 1).filter((row) => row.some(hasValue))
      .map((row) => Object.fromEntries(columns.map(({ name, index }) => [name, String(row[index] ?? "").trim()]))),
  };
}

const CSVUpload = ({ onDataParsed, uploadedFile }: CSVUploadProps) => {
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [reading, setReading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(0);
  const hint = useId();

  useEffect(() => () => { latest.current++; }, []);

  async function readFile(file: File) {
    const request = ++latest.current;
    setError("");
    if (!/\.(csv|xlsx|xls|ods)$/i.test(file.name)) {
      setReading(false);
      setError("Choose a CSV or Excel file.");
      return;
    }
    setReading(true);
    try {
      const { headers, rows } = await parseSpreadsheet(file);
      if (!headers.length || headers.some((header) => !header) || new Set(headers).size !== headers.length) {
        throw new Error("Give each column a unique heading in the first row.");
      }
      if (!rows.length) throw new Error("Add at least one recipient row.");
      if (request === latest.current) onDataParsed(headers, rows, file.name);
    } catch (error) {
      if (request === latest.current) setError(error instanceof Error ? error.message : "Could not read this file.");
    } finally {
      if (request === latest.current) setReading(false);
    }
  }

  return (
    <div className="space-y-3">
      <div
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const file = event.dataTransfer.files[0];
          if (file) void readFile(file);
        }}
        className={`space-y-3 rounded-xl border-2 border-dashed px-4 py-6 text-center ${dragging ? "border-primary bg-secondary" : "bg-muted/40"}`}
      >
        <span className="mx-auto grid size-10 place-items-center rounded-lg bg-secondary text-primary">
          {uploadedFile ? <FileSpreadsheet className="size-5" /> : <Upload className="size-5" />}
        </span>
        <div>
          <p className="break-words font-semibold">{uploadedFile?.name ?? "Drop a spreadsheet here"}</p>
          <p id={hint} className="mt-1 text-xs text-muted-foreground">
            {uploadedFile ? `${uploadedFile.rows.toLocaleString("en-IN")} recipient rows found` : "CSV, XLSX, XLS or ODS with a column for recipient names."}
          </p>
        </div>
        <input ref={input} type="file" accept=".csv,.xlsx,.xls,.ods" aria-label="Recipient spreadsheet" className="hidden" onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void readFile(file);
        }} />
        <Button type="button" variant="outline" aria-describedby={hint} disabled={reading} onClick={() => input.current?.click()}>
          {reading && <Loader2 className="animate-spin" />}{reading ? "Reading file…" : uploadedFile ? "Replace file" : "Choose file"}
        </Button>
      </div>
      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />{error}
        </p>
      )}
    </div>
  );
};

export default CSVUpload;
