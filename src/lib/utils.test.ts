import { describe, expect, it } from "vitest";
import { errorMessage } from "./utils";

describe("error messages", () => {
  it("explains a dropped connection in every browser's wording", () => {
    for (const message of ["TypeError: Failed to fetch", "NetworkError when attempting to fetch resource.", "Load failed"]) {
      expect(errorMessage({ message }, "Fallback")).toBe("Could not connect. Check your internet and try again.");
    }
  });

  it("keeps a specific message and falls back when there is none", () => {
    expect(errorMessage(new Error("Not enough credits"), "Fallback")).toBe("Not enough credits");
    expect(errorMessage(null, "Fallback")).toBe("Fallback");
  });
});
