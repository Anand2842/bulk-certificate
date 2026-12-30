import Papa from "papaparse";

export type SpreadsheetRow = Record<string, string>;
/** `numbers` holds each row's number in the file. `sheets` is set when an Excel file has more than one. */
export interface Spreadsheet { headers: string[]; rows: SpreadsheetRow[]; numbers: number[]; blank: number; sheet?: string; sheets?: string[] }

const hasValue = (cell: unknown) => String(cell ?? "").trim() !== "";
const shown = 10;

/** "Rows 4, 9 and 3 more", using the row numbers the person sees in their file. */
export function listRows(rows: number[]) {
  const list = rows.slice(0, shown).join(", ");
  return `${rows.length === 1 ? "Row" : "Rows"} ${list}${rows.length > shown ? ` and ${rows.length - shown} more` : ""}`;
}

/** The positions of rows that repeat an earlier person: the same name and email, or with no email, the same whole row. */
export function repeatedRows(rows: SpreadsheetRow[], nameColumn: string, emailColumn: string) {
  const seen = new Set<string>();
  return rows.flatMap((row, index) => {
    const email = emailColumn && row[emailColumn];
    const key = (email ? [row[nameColumn], email] : ["", ...Object.values(row)]).join("\u0000").toLowerCase().replace(/ +/g, " ");
    if (seen.has(key)) return [index];
    seen.add(key);
    return [];
  });
}

/** "Row 4 has" or "Rows 4, 9 and 3 more have". */
const rowsHave = (rows: number[]) => `${listRows(rows)} ${rows.length === 1 ? "has" : "have"}`;

function decodeCsv(bytes: ArrayBuffer) {
  const start = new Uint8Array(bytes.slice(0, 2));
  if (start[0] === 0xff && start[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("This CSV is not saved as UTF-8, so some letters in names would be wrong. In Excel, save it again as “CSV UTF-8”, or upload the Excel file.");
  }
}

/** Turns a grid into named rows, or says which rows are wrong. Nothing is moved, dropped or guessed. */
function readGrid(grid: string[][], headerIndex: number, checkShortRows: boolean): Spreadsheet {
  const headings = (grid[headerIndex] ?? []).map((value) => String(value ?? "").replace(/[\r\n]+/g, " ").trim());
  while (headings.length && !headings[headings.length - 1]) headings.pop();
  const problems: string[] = [];
  const short: number[] = [], long: number[] = [], lost: number[] = [], broken: number[] = [];
  const rows: SpreadsheetRow[] = [];
  const numbers: number[] = [];
  const unnamed = new Set<number>();

  grid.forEach((cells, index) => {
    if (index <= headerIndex || !cells.some(hasValue)) return;
    if (checkShortRows && cells.length < headings.length) short.push(index + 1);
    if (cells.slice(headings.length).some(hasValue)) long.push(index + 1);
    if (cells.some((cell) => /\?{3,}/.test(String(cell)))) lost.push(index + 1);
    if (cells.some((cell) => /^#(N\/A|REF!|VALUE!|NAME\?|DIV\/0!|NUM!|NULL!)$/.test(String(cell).trim()))) broken.push(index + 1);
    headings.forEach((name, column) => { if (!name && hasValue(cells[column])) unnamed.add(column + 1); });
    numbers.push(index + 1);
    rows.push(Object.fromEntries(headings.flatMap((name, column) => name ? [[name, String(cells[column] ?? "").trim()]] : [])));
  });

  if (short.length) problems.push(`${rowsHave(short)} fewer values than there are column headings, so details could land in the wrong column.`);
  if (long.length) problems.push(`${rowsHave(long)} more values than there are column headings.`);
  if (unnamed.size) problems.push(`Column ${[...unnamed].join(", ")} has values but no heading.`);
  if (lost.length) problems.push(`${rowsHave(lost)} “???” where letters were lost. Upload the Excel file, or save it as “CSV UTF-8”.`);
  if (broken.length) problems.push(`${rowsHave(broken)} a formula error such as #N/A.`);
  if (problems.length) throw new Error(`${problems.join(" ")} Correct the file and upload it again.`);

  const headers = headings.filter(Boolean);
  if (!headers.length || new Set(headers).size !== headers.length) throw new Error("Give each column a unique heading in the first row.");
  if (!rows.length) throw new Error("Add at least one recipient row.");
  // Empty lines after the last person are not worth mentioning.
  return { headers, rows, numbers, blank: numbers[numbers.length - 1] - headerIndex - 1 - rows.length };
}

export async function readSpreadsheet(name: string, bytes: ArrayBuffer, chosenSheet?: string): Promise<Spreadsheet> {
  if (name.toLowerCase().endsWith(".csv")) {
    const text = decodeCsv(bytes);
    // Empty lines hide the separator of a two-column file, so find it without them. Then keep them, so row numbers match the file.
    const { delimiter } = Papa.parse(text, { preview: 10, skipEmptyLines: "greedy" }).meta;
    const csv = Papa.parse<string[]>(text, { delimiter, skipEmptyLines: false });
    const fatal = csv.errors.find(({ code }) => code !== "UndetectableDelimiter");
    if (fatal) throw new Error(`Row ${(fatal.row ?? 0) + 1} has a quotation mark that is not closed. Correct the file and upload it again.`);
    return readGrid(csv.data, csv.data.findIndex((row) => row.some(hasValue)), true);
  }

  const XLSX = await import("xlsx");
  let workbook: ReturnType<typeof XLSX.read>;
  try {
    workbook = XLSX.read(bytes, { type: "array" });
  } catch {
    throw new Error("This file could not be opened. It may be damaged or locked with a password. Save it again in Excel without a password, then upload it.");
  }
  const hasCells = (name: string) => Boolean(workbook.Sheets[name]?.["!ref"]);
  const sheetName = chosenSheet ?? workbook.SheetNames.find(hasCells) ?? workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  if (!sheet?.["!ref"]) throw new Error("This file is empty.");

  // Read displayed dates and identifiers, including leading zeros and merged titles. Start at A1 so row numbers match the file.
  const range = XLSX.utils.decode_range(sheet["!ref"]);
  range.s = { r: 0, c: 0 };
  const grid = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, defval: "", raw: false, blankrows: true, range });
  const firstRow = grid.findIndex((row) => row.some(hasValue));
  const startsWithMergedTitle = sheet["!merges"]?.some((merge) => merge.s.r === firstRow && merge.e.c > merge.s.c);
  const headerIndex = startsWithMergedTitle ? grid.findIndex((row, index) => index > firstRow && row.some(hasValue)) : firstRow;
  let result: Spreadsheet;
  try {
    result = readGrid(grid, headerIndex, false);
  } catch (error) {
    // The people may be on another sheet, so let the person choose it.
    throw Object.assign(error as Error, { sheet: sheetName, sheets: workbook.SheetNames.filter(hasCells) });
  }
  const sheets = workbook.SheetNames.filter(hasCells);
  return sheets.length > 1 ? { ...result, sheet: sheetName, sheets } : result;
}
