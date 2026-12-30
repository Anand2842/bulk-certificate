import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { listRows, readSpreadsheet, repeatedRows } from "./spreadsheet";

const csv = (text: string) => readSpreadsheet("people.csv", new TextEncoder().encode(text).buffer as ArrayBuffer);
const xlsx = (rows: unknown[][], more: string[] = []) => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), "People");
  for (const name of more) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["x"]]), name);
  return readSpreadsheet("people.xlsx", XLSX.write(book, { type: "array", bookType: "xlsx" }));
};

describe("CSV files", () => {
  it("reads quoted commas, blank lines, Hindi names and a byte order mark", async () => {
    expect(await csv("\uFEFFName, Course\r\n\"Sharma, Priya\",Tally\r\n\r\nप्रिया शर्मा,\r\n")).toEqual({
      headers: ["Name", "Course"], rows: [{ Name: "Sharma, Priya", Course: "Tally" }, { Name: "प्रिया शर्मा", Course: "" }],
      numbers: [2, 4], blank: 1,
    });
  });
  it("reads a single column", async () => expect((await csv("Name\nAsha\nRavi")).rows).toHaveLength(2));
  it("reads two columns split by semicolons or tabs", async () => {
    const people = { headers: ["Name", "Email"], rows: [{ Name: "Asha", Email: "a@example.com" }] };
    expect(await csv("Name;Email\nAsha;a@example.com\n")).toMatchObject({ ...people, blank: 0 });
    expect(await csv("Name\tEmail\n\nAsha\ta@example.com\n\n")).toMatchObject({ ...people, numbers: [3], blank: 1 });
  });
  it("names every row that would shift a column, using the file's own row numbers", async () => {
    await expect(csv("Name,Course,Date\nAsha,Tally,1 Jan\n\nRavi,2 Jan\nMeena,Excel")).rejects.toThrow("Rows 4, 5 have fewer values");
    await expect(csv("Name,Course\nAsha,Tally,1 Jan")).rejects.toThrow("Row 2 has more values");
  });
  it("lists the first ten rows and counts the rest", async () => {
    await expect(csv(`Name,Course\n${Array(13).fill("Asha").join("\n")}`)).rejects.toThrow("Rows 2, 3, 4, 5, 6, 7, 8, 9, 10, 11 and 3 more have fewer");
  });
  it("allows trailing commas", async () => expect((await csv("Name,Course,,\nAsha,Tally,,")).headers).toEqual(["Name", "Course"]));
  it("refuses lost letters, other encodings, open quotes and repeated headings", async () => {
    await expect(csv("Name\n?????? ????")).rejects.toThrow("letters were lost");
    await expect(readSpreadsheet("a.csv", new Uint8Array([0x4e, 0x0a, 0xe9, 0x41]).buffer)).rejects.toThrow("UTF-8");
    await expect(csv("Name,Course\n\"Asha,Tally\nRavi,Excel")).rejects.toThrow("quotation mark");
    await expect(csv("Name,Name\nAsha,Ravi")).rejects.toThrow("unique heading");
    await expect(csv("Name\n")).rejects.toThrow("at least one recipient");
  });
});

describe("Excel files", () => {
  it("keeps displayed values and offers every sheet", async () => {
    const result = await xlsx([["Name", "Roll"], ["Asha", "007"]], ["Notes"]);
    expect(result).toMatchObject({ rows: [{ Name: "Asha", Roll: "007" }], sheet: "People", sheets: ["People", "Notes"] });
  });
  it("reads the chosen sheet, and still offers the others when one cannot be read", async () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["List for 2027"]]), "Cover");
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Name"], ["Asha"]]), "People");
    const file = XLSX.write(book, { type: "array", bookType: "xlsx" });
    await expect(readSpreadsheet("a.xlsx", file)).rejects.toMatchObject({ sheet: "Cover", sheets: ["Cover", "People"] });
    expect((await readSpreadsheet("a.xlsx", file, "People")).rows).toEqual([{ Name: "Asha" }]);
  });
  it("accepts an empty last cell", async () => expect((await xlsx([["Name", "Course"], ["Asha"]])).rows).toEqual([{ Name: "Asha", Course: "" }]));
  it("explains a damaged file", async () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Name"], ["Asha"]]), "People");
    const file: ArrayBuffer = XLSX.write(book, { type: "array", bookType: "xlsx" });
    await expect(readSpreadsheet("a.xlsx", file.slice(0, file.byteLength / 2))).rejects.toThrow("damaged or locked");
  });
  it("refuses values with no heading and formula errors", async () => {
    await expect(xlsx([["Name"], ["Asha", "Tally"]])).rejects.toThrow("Row 2 has more values");
    await expect(xlsx([["Name", "", "Date"], ["Asha", "Tally", "1 Jan"]])).rejects.toThrow("Column 2 has values but no heading");
    await expect(xlsx([["Name"], ["#N/A"]])).rejects.toThrow("formula error");
  });
});

describe("Repeated people", () => {
  const row = (Name: string, Email: string, Course = "Tally") => ({ Name, Email, Course });
  it("compares name and email, whatever the capitals and spaces", () =>
    expect(repeatedRows([row("Asha Rao", "a@x.in"), row("asha  rao", "A@x.in", "Excel"), row("Ravi Rao", "a@x.in")], "Name", "Email")).toEqual([1]));
  it("without an email, only the same whole row is a repeat", () => {
    expect(repeatedRows([row("Rahul Kumar", ""), row("Rahul Kumar", "", "Excel"), row("Rahul Kumar", "")], "Name", "Email")).toEqual([2]);
    expect(repeatedRows([row("Rahul Kumar", "a@x.in"), row("Rahul Kumar", "b@x.in")], "Name", "")).toEqual([]);
  });
  it("lists rows in words", () => expect([listRows([4]), listRows([4, 9])]).toEqual(["Row 4", "Rows 4, 9"]));
});
