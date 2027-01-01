import { describe, expect, it } from "vitest";
import { correctableDetails } from "./correctable-details";

describe("details an issuer can correct", () => {
  it("uses the design's words, leaves out copies of the name, and keeps empty details", () => {
    const data = { course: "Taly", Issue_Date: "1 Jan", roll_no: "", copy: "Asha Rao", count: 3 };
    const design = { fields: [{ fieldKey: "course", label: "Course title" }, { fieldKey: "line", label: "{{course}} passed" }] };
    expect(correctableDetails("Asha Rao", data, design)).toEqual([
      { key: "course", value: "Taly", label: "Course title" }, { key: "Issue_Date", value: "1 Jan", label: "Issue Date" }, { key: "roll_no", value: "", label: "roll no" },
    ]);
  });

  it("copes with a certificate that has no details or saved design", () => {
    expect(correctableDetails("Asha Rao", null)).toEqual([]);
    expect(correctableDetails("Asha Rao", { course: "Tally" }, null)).toEqual([{ key: "course", value: "Tally", label: "course" }]);
  });
});
