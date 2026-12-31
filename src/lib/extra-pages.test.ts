import { describe, expect, it } from "vitest";
import { buildPage, fillBody, guessRole, newPage, pageHeaders, pageLimit, pageProblems } from "./extra-pages";

const headers = ["Roll No", "Maths Marks", "Maths Out Of", "science_marks", "Attendance", "Remarks", "Role"];
const rows = [{ "Roll No": "7", "Maths Marks": "88", "Maths Out Of": "100", science_marks: "92", Attendance: "94%", Remarks: "Good", Role: "Clerk" }];

describe("extra pages", () => {
  it("joins a subject's columns and keeps the keys the certificate already uses", () => {
    const page = buildPage(newPage("marksheet", headers, rows), headers, "Name", (header) => header === "Roll No" ? "roll" : header);
    expect(page.subjects).toEqual([{ name: "Maths", marks: "Maths Marks", outOf: "Maths Out Of" }, { name: "science", marks: "science_marks" }]);
    expect(page.details[0]).toEqual({ label: "Roll No", key: "roll" });
    expect(page.remarks).toBe("Remarks");
  });

  it("fills a letter from the columns it names, and saves only those", () => {
    const draft = { ...newPage("internship", headers, rows), body: "{{ Name }} was a {{role}} at {{issuer}}." };
    expect(pageProblems(draft, headers, "Name")).toEqual([]);
    expect(pageHeaders(draft, headers)).toEqual(["Role"]);
    const body = buildPage(draft, headers, "Name", (header) => header).body!;
    expect(fillBody(body, { recipient_name: "Asha", issuer: "Institute", Role: "Clerk" })).toBe("Asha was a Clerk at Institute.");
  });

  it("explains what stops a page", () => {
    const draft = newPage("marksheet", headers, rows);
    expect(pageProblems({ ...draft, title: " ", body: "{{Seat}}" }, headers, "Name")).toHaveLength(2);
    expect(pageProblems({ ...draft, roles: {} }, headers, "Name")).toEqual(["This page is empty. Choose at least one column."]);
    expect(guessRole("Maths", "marksheet", [{ Maths: "81" }])).toBe("marks");
    expect(guessRole("Hobby", "marksheet", [{ Hobby: "Chess" }])).toBe("detail");
  });

  it("follows the plan", () => expect(["free", "starter", "growth", "institute", "enterprise", undefined].map(pageLimit)).toEqual([0, 0, 1, 10, 10, 0]));
});
