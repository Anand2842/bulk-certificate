// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MAX_PRINT_PROFILE_BYTES, validatePrintProfile } from "./print-icc.mjs";

function profileHeader() {
  const bytes = new Uint8Array(152);
  const view = new DataView(bytes.buffer);
  const text = new TextEncoder();
  view.setUint32(0, bytes.length);
  bytes[8] = 4;
  bytes.set(text.encode("prtrCMYKLab "), 12);
  bytes.set(text.encode("acsp"), 36);
  view.setUint32(128, 1);
  bytes.set(text.encode("desc"), 132);
  view.setUint32(136, 144);
  view.setUint32(140, 8);
  return bytes;
}

describe("printer ICC header", () => {
  it("accepts a bounded CMYK output profile header", () => {
    const profile = profileHeader();
    expect(() => validatePrintProfile(profile.buffer)).not.toThrow();
    const padded = new Uint8Array(profile.length + 4);
    padded.set(profile, 4);
    expect(() => validatePrintProfile(padded.subarray(4))).not.toThrow();
  });

  it("rejects RGB, display profiles, and unsupported ICC versions", () => {
    for (const [offset, signature] of [[16, "RGB "], [12, "mntr"], [8, "\u0005"]] as const) {
      const profile = profileHeader();
      profile.set(new TextEncoder().encode(signature), offset);
      expect(() => validatePrintProfile(profile)).toThrow(/CMYK output ICC profile/);
    }
  });

  it("rejects oversized files, truncated files, and invalid tag ranges", () => {
    const profile = profileHeader();
    const view = new DataView(profile.buffer);
    expect(() => validatePrintProfile(new Uint8Array(MAX_PRINT_PROFILE_BYTES + 1))).toThrow();
    expect(() => validatePrintProfile(profile.subarray(0, 144))).toThrow();
    view.setUint32(136, 132);
    expect(() => validatePrintProfile(profile)).toThrow();
    view.setUint32(136, 144);
    view.setUint32(140, 16);
    expect(() => validatePrintProfile(profile)).toThrow();
  });
});
