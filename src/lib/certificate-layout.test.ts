import { describe, expect, it } from "vitest";
import { computePdfBaselineY, getBaselineOffset, getTextAnchorTop, getTextAnchorTransform, resolveFieldValue, sanitizeText } from "./certificate-layout";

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
