import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { readSpreadsheet, type SpreadsheetRow } from "@/lib/spreadsheet";

interface CSVUploadProps {
  onDataParsed: (headers: string[], rows: SpreadsheetRow[], filename: string, numbers: number[]) => void;
  uploadedFile: { name: string; rows: number } | null;
}

const CSVUpload = ({ onDataParsed, uploadedFile }: CSVUploadProps) => {
  const [error, setError] = useState("");
  const [blank, setBlank] = useState(0);
  const [book, setBook] = useState<{ file: File; sheet: string; sheets: string[] } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [reading, setReading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(0);
  const hint = useId();

  useEffect(() => () => { latest.current++; }, []);

  async function readFile(file: File, chosenSheet?: string) {
    const request = ++latest.current;
    setError("");
    if (!/\.(csv|xlsx|xls|ods)$/i.test(file.name)) {
      setReading(false);
      setError("Choose a CSV or Excel file.");
      return;
    }
    setReading(true);
    try {
      const { headers, rows, numbers, blank, sheet, sheets } = await readSpreadsheet(file.name, await file.arrayBuffer(), chosenSheet);
      if (request === latest.current) {
        setBlank(blank);
        setBook(sheet && sheets ? { file, sheet, sheets } : null);
        onDataParsed(headers, rows, file.name, numbers);
      }
    } catch (error) {
      if (request !== latest.current) return;
      setError(error instanceof Error ? error.message : "Could not read this file.");
      const { sheet, sheets } = error as { sheet?: string; sheets?: string[] };
      setBook(sheet && sheets && sheets.length > 1 ? { file, sheet, sheets } : null);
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
          {uploadedFile && blank > 0 && <p className="mt-1 text-xs text-muted-foreground">{blank === 1 ? "1 blank row was" : `${blank.toLocaleString("en-IN")} blank rows were`} skipped.</p>}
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
      {book && (
        <div className="space-y-2">
          <label htmlFor={`${hint}-sheet`} className="text-sm font-semibold">This file has {book.sheets.length} sheets. Use</label>
          <select id={`${hint}-sheet`} value={book.sheet} disabled={reading} onChange={(event) => void readFile(book.file, event.target.value)}
            className="h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm">
            {book.sheets.map((name) => <option key={name}>{name}</option>)}
          </select>
        </div>
      )}
      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />{error}
        </p>
      )}
    </div>
  );
};

export default CSVUpload;
