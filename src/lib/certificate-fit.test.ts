import { describe, expect, it } from "vitest";
import { builtInIssuanceTemplate, certificateDesigns } from "./certificate-designs";
import { checkFit } from "./certificate-fit";
import type { PreviewField } from "@/components/CertificatePreview";

const design = (id: string) => certificateDesigns.find((item) => item.id === id)!;
const person = (recipientName: string, course = "Data Analytics") => ({ recipientName, recipientData: { course, date: "1 January 2027" } });
const check = (id: string, people: ReturnType<typeof person>[]) => checkFit(builtInIssuanceTemplate(design(id)), design(id).fields, people);

describe("hardest-name check", () => {
  it("puts the widest name first, not the one with the most letters", () => {
    const [name] = check("signal", [person("Asha Rao"), person("Lili Illi Lilli"), person("MAHAM WAMMOW")]);
    expect(name).toMatchObject({ label: "Recipient name", row: 2, value: "MAHAM WAMMOW", state: "fits" });
  });

  it("finds the longest course in its own row", () => {
    const fits = check("signal", [person("Maximiliana Wolfeschlegelstein"), person("Asha", "Advanced Certificate in Data Analytics and Visualisation")]);
    expect(fits.map(({ label, row }) => [label, row])).toEqual([["Recipient name", 0], ["Course or programme", 1], ["Completion date", 0]]);
  });

  it("warns when a name shrinks below a readable size, and lists every such row", () => {
    const long = "Venkata Subrahmanya Satyanarayana ".repeat(3).trim();
    const [name] = check("completion", [person(long), person("Asha"), person(long)]);
    expect(name).toMatchObject({ state: "small", rows: [0, 2] });
    expect(name.fontSize).toBeLessThan(12);
    expect(name.value).toBe(long); // whole, never cut
  });

  it("puts a title that does not fit before a name that does", () => {
    const [first] = check("signal", [person("Asha Rao"), person("Ravi", "Faculty Development Programme on Outcome Based Education ".repeat(8).trim())]);
    expect(first).toMatchObject({ label: "Course or programme", row: 1, state: "over", rows: [1] });
  });

  it("sees a three-line title run into a two-line name, and a line run off the page or into the QR code", () => {
    const line = (key: string, y: number, more: Partial<PreviewField> = {}): PreviewField => ({
      id: key, field_key: key, label: key, x_position: 50, y_position: y, font_size: 24, font_color: "#000", font_weight: "normal",
      text_align: "center", vertical_align: "middle", max_width: 500, fit_mode: "wrap", min_font_size: 8, max_lines: 3, ...more,
    });
    const title = "National Faculty Development Programme on Outcome Based Education and Accreditation for Engineering Colleges";
    const name = "Venkata Satyanarayana Lakshmi Narasimha Subrahmanyam Chakravarthula";
    const page = builtInIssuanceTemplate(design("signal"));
    const run = (fields: PreviewField[], who = name) => checkFit(page, fields, [person("Asha", "Short"), person(who, title)]);
    const roomy = run([line("course", 25), line("recipient_name", 55, { max_lines: 2 })]);
    expect(roomy.map(({ state }) => state)).toEqual(["fits", "fits"]);
    const tight = run([line("course", 40), line("recipient_name", 50, { max_lines: 2 })]);
    expect(tight.map(({ state, row }) => [state, row])).toEqual([["over", 1], ["over", 1]]);
    expect(run([line("recipient_name", 50, { font_size: 40, max_width: null })])[0].state).toBe("over");
    expect(run([line("recipient_name", 88, { x_position: 80, max_width: 200, max_lines: 1 })], "Asha Rao Kulkarni")[0].state).toBe("over");
  });

  it("finds no problem in any design's own sample", () => {
    for (const item of certificateDesigns.filter(({ language }) => !language)) {
      const fits = checkFit(builtInIssuanceTemplate(item), item.fields, [{ recipientName: item.sampleName, recipientData: item.sampleData }]);
      expect(fits.map(({ state }) => state), item.id).toEqual(item.fields.map(() => "fits"));
    }
  });

  it("checks 10,000 people quickly", () => {
    const people = Array.from({ length: 10_000 }, (_, index) => person(`Venkata Subrahmanya Satyanarayana Lakshmi Narasimha ${index}`));
    const start = performance.now();
    check("completion", people);
    // About 1.5 seconds alone; the room is for a busy computer.
    expect(performance.now() - start).toBeLessThan(10_000);
  }, 20_000);
});
