import { describe, expect, it } from "vitest";
import { certificateDesigns, unreviewedDesigns } from "./certificate-designs";
import { designLabels, occasions, purposes, searchDesigns } from "./design-search";

const find = (query: string) => searchDesigns(query, certificateDesigns).map(({ id }) => id);

describe("template search", () => {
  it("finds every occasion by each way of typing it", () => {
    for (const [occasion, aliases] of Object.entries(occasions)) {
      const expected = find(aliases[0]);
      expect(expected.length, occasion).toBeGreaterThan(0);
      for (const alias of aliases) expect(find(alias), alias).toEqual(expected);
    }
  });

  it("finds a design for every purpose", () => {
    for (const aliases of Object.values(purposes)) for (const alias of aliases) expect(find(alias).length, alias).toBeGreaterThan(0);
  });

  it("finds the occasions that used to return nothing", () => {
    for (const query of ["FDP", "F.D.P.", "convocation", "sports day", "Cultural  Fest", "fdp certificate", "certificate for sports day", "खेल दिवस", "khel diwas"]) {
      expect(find(query), query).toContain("participation");
    }
  });

  it("never offers a design whose printed wording makes the wrong claim", () => {
    const winners = ["event-competition", "coaching-topper", "corporate-employee"];
    for (const query of ["sports day participation", "cultural fest volunteer", "convocation", "fdp", "webinar"]) {
      expect(find(query).filter((id) => winners.includes(id)), query).toEqual([]);
    }
    expect(find("sports day runner-up")).toEqual(["achievement", "event-competition"]);
    expect(find("convocation").filter((id) => designLabels[id].includes("completion"))).toEqual([]);
    expect(find("attendance")).toEqual(["participation"]);
    for (const query of ["convocation degree", "marksheet", "fdp winner", "internship sports day"]) expect(find(query), query).toEqual([]);
  });

  it("still finds designs by name, style, sector and language, and while typing", () => {
    for (const design of certificateDesigns) expect(find(design.name), design.name).toContain(design.id);
    expect(find("midnight premium")).toEqual(["midnight"]);
    expect(find("merit")).toEqual(["coaching-merit"]);
    expect(find("long service")).toEqual(["corporate-service"]);
    expect(searchDesigns("Beauty Hindi", unreviewedDesigns).map(({ id }) => id)).toEqual(["beauty-hindi"]);
    expect(find("Beauty Hindi")).toEqual([]); // not offered yet
    for (const query of ["convoc", "sports d", "hacka", "cultural f"]) expect(find(query), query).toContain("participation");
    expect(find("")).toHaveLength(certificateDesigns.length);
  });

  it("labels every design", () => {
    for (const { id } of [...certificateDesigns, ...unreviewedDesigns]) expect(designLabels[id]?.length, id).toBeGreaterThan(0);
  });
});
