import { describe, expect, it } from "vitest";
import { backgroundPictureNote } from "./certificate-page";

describe("Uploaded background", () => {
  const a4 = { width: 842, height: 595 };
  it("says nothing about a sharp A4 picture", () => expect(backgroundPictureNote({ width: 3508, height: 2480 }, a4)).toBe(""));
  it("warns about another shape and a small picture", () => {
    expect(backgroundPictureNote({ width: 4000, height: 2000 }, a4)).toMatch(/left and right edges will be cut off\.$/);
    expect(backgroundPictureNote({ width: 2480, height: 3508 }, a4)).toContain("top and bottom");
    expect(backgroundPictureNote({ width: 842, height: 595 }, a4)).toBe("It is 842 × 595 pixels and may look blurred in print. Use at least 1754 × 1240.");
  });
});
