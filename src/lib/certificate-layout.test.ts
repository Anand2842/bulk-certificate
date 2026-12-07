import { describe, expect, it } from "vitest";
import { computeFieldLayout, computePdfBaselineY, fitSingleLineFontSize, getBaselineOffset, getTextAnchorTop, getTextAnchorTransform, resolveFieldValue, sanitizeText, wrapText } from "./certificate-layout";

describe("certificate text anchors", () => {
  it("keeps horizontal anchors stable across vertical modes", () => {
    expect(getTextAnchorTransform("left", "middle")).toBe("translate(0, -50%)");
    expect(getTextAnchorTransform("center", "top")).toBe("translate(-50%, 0)");
    expect(getTextAnchorTransform("right", "bottom")).toBe("translate(-100%, -100%)");
  });

  it("positions baseline by moving the top above the saved anchor", () => {
    expect(getTextAnchorTop(40, 20, "middle")).toBe("40%");
    expect(getTextAnchorTop(40, 20, "baseline")).toBe(`calc(40% - ${getBaselineOffset(20)}px)`);
  });

  it("matches the PDF positioning to the saved vertical anchor", () => {
    const offset = getBaselineOffset(20);
    expect(computePdfBaselineY(100, 50, 20, 2, 0, "top")).toBe(50 - offset);
    expect(computePdfBaselineY(100, 50, 20, 2, 0, "middle")).toBe(76 - offset);
    expect(computePdfBaselineY(100, 50, 20, 2, 0, "bottom")).toBe(102 - offset);
    expect(computePdfBaselineY(100, 50, 20, 2, 1, "baseline")).toBe(24);
  });
});

describe("certificate text", () => {
  it("shrinks long single-line values to their maximum width", () => {
    expect(fitSingleLineFontSize(42, 840, 600)).toBe(30);
    expect(fitSingleLineFontSize(42, 580, 600)).toBe(42);
    expect(fitSingleLineFontSize(42, 840, null)).toBe(42);
  });

  it("keeps names in their original scripts while cleaning whitespace", () => {
    expect(sanitizeText("  किरण\tशर्मा\n– Łukasz  ")).toBe("किरण शर्मा – Łukasz");
  });

  it("resolves Unicode text consistently in the preview and the PDF", () => {
    expect(resolveFieldValue(
      { fieldKey: "recipient_name", label: "Child name" },
      { recipientName: "किरण शर्मा", recipientData: {} },
    )).toBe("किरण शर्मा");
  });
});

describe("certificate field fitting", () => {
  const measure = (text: string, size = 40) => text.length * size / 4;

  it("keeps short names at the selected size", () => {
    expect(computeFieldLayout({
      text: "Ananya Rao", fontSize: 40, maxWidth: 600, measure,
    })).toEqual({ fontSize: 40, lines: ["Ananya Rao"], overflow: false });
  });

  it("never enlarges text in shrink mode", () => {
    expect(computeFieldLayout({
      text: "Ananya", fontSize: 40, maxWidth: 600, fitMode: "shrink", measure,
    }).fontSize).toBe(40);
  });

  it("shrinks a single line when the fit mode is shrink", () => {
    const text = "A very long recipient name";
    const result = computeFieldLayout({
      text, fontSize: 40, maxWidth: 200, minFontSize: 8,
      fitMode: "shrink", measure,
    });
    expect(result.fontSize).toBeCloseTo(40 * 200 / (text.length * 10));
    expect(result.lines).toEqual([text]);
  });

  it("wraps long names and shrinks only to fit the line limit", () => {
    const text = "Alexandria Christopher Montgomery";
    const result = computeFieldLayout({
      text, fontSize: 40, maxWidth: 200, minFontSize: 8,
      maxLines: 2, fitMode: "shrink_wrap", measure,
    });
    expect(result.fontSize).toBeLessThan(40);
    expect(result.fontSize).toBeGreaterThanOrEqual(8);
    expect(result.lines.length).toBeLessThanOrEqual(2);
    expect(result.lines.join(" ")).toBe(text);
    expect(result.overflow).toBe(false);
  });

  it("breaks unbroken tokens instead of letting them overflow", () => {
    expect(wrapText("ABCDEFGHIJ", measure, 35)).toEqual(["ABC", "DEF", "GHI", "J"]);
    expect(wrapText("प्रज्ञाश्री", measure, 40)).toEqual(["प्र", "ज्ञा", "श्री"]);
  });

  it("reports overflow when the minimum size still cannot fit", () => {
    const result = computeFieldLayout({
      text: "This name is far too long for the available space", fontSize: 40, maxWidth: 80,
      minFontSize: 20, maxLines: 1, fitMode: "shrink_wrap", measure,
    });
    expect(result.overflow).toBe(true);
  });
});
