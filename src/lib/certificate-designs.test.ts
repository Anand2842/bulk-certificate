import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { certificateArtwork } from "./certificate-brand";
import { certificateDesigns, designGroups, templateFamilies } from "./certificate-designs";

describe("built-in designs", () => {
  const sector = certificateDesigns.filter((design) => design.sector);

  it("offers thirty sector designs, six of them in Hindi or Marathi", () => {
    expect(sector).toHaveLength(30);
    expect(sector.filter(({ language }) => language)).toHaveLength(6);
  });

  it("has artwork, a unique ID and a filled-in sample for every design", () => {
    expect(new Set(certificateDesigns.map(({ id }) => id)).size).toBe(certificateDesigns.length);
    for (const design of certificateDesigns) {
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
});
