import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { certificateArtwork } from "./certificate-brand";
import { certificateDesigns, designGroups, designLanguages, templateFamilies, unreviewedDesigns } from "./certificate-designs";
import { searchDesigns } from "./design-search";

describe("built-in designs", () => {
  const sector = certificateDesigns.filter((design) => design.sector);

  it("offers 24 sector designs, all in English", () => {
    expect(sector).toHaveLength(24);
    expect(sector.filter(({ language }) => language)).toEqual([]);
    expect(designLanguages).toBe("English");
  });

  it("keeps every design in an Indian language back until a native speaker signs it off", () => {
    const count = (name: string) => unreviewedDesigns.filter(({ language }) => language === name).length;
    expect(["Hindi", "Marathi", "Tamil", "Telugu", "Kannada", "Malayalam", "Bengali", "Bhojpuri"].map(count)).toEqual([5, 1, 6, 6, 6, 6, 6, 6]);
    expect(designGroups.flatMap(({ designs }) => designs).filter((design) => unreviewedDesigns.includes(design))).toEqual([]);
  });

  it("has artwork, a unique ID and a filled-in sample for every design", () => {
    const all = [...certificateDesigns, ...unreviewedDesigns];
    expect(new Set(all.map(({ id }) => id)).size).toBe(all.length);
    for (const design of all) {
      expect(existsSync(`public${design.artwork}`), design.artwork).toBe(true);
      expect(design.fields.map(({ field_key }) => field_key).filter((key) => key !== "recipient_name").sort()).toEqual(Object.keys(design.sampleData).sort());
    }
  });

  it("has a copy without the Q seal for each design that carries it", () => {
    for (const { artwork } of templateFamilies) {
      const plain = certificateArtwork(artwork, false);
      expect(plain).not.toBe(artwork);
      expect(existsSync(`public${plain}`), plain).toBe(true);
      expect(certificateArtwork(artwork, true)).toBe(artwork);
      expect(certificateArtwork(artwork)).toBe(artwork); // issued before plans: drawn as it was
    }
    expect(certificateArtwork("https://files.example/designs/signal.png", false)).toBe("https://files.example/designs/signal.png");
  });

  it("shows every design in a gallery group", () => {
    const shown = new Set(designGroups.flatMap(({ designs }) => designs));
    expect(certificateDesigns.filter((design) => !shown.has(design))).toEqual([]);
    expect(designGroups.every(({ designs }) => designs.length > 0)).toBe(true);
  });

  it("does not offer a birth certificate, which only the government can issue, but keeps the artwork that issued ones are drawn from", () => {
    expect([...certificateDesigns, ...unreviewedDesigns].filter((design) => /birth/i.test(JSON.stringify(design)))).toEqual([]);
    expect(searchDesigns("birth certificate", certificateDesigns)).toEqual([]);
    expect(existsSync("public/designs/birth.png")).toBe(true);
  });
});
