import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NameListSuggestion, NameSuggestion } from "@/components/NameSuggestion";
import { deliveryText } from "../../supabase/functions/_shared/delivery-languages.ts";
import { reportLabel, reportLabels } from "./report-labels";
import { shareText } from "./share-captions";
import { suggestName } from "./transliterate";
import { fillText, isSignedOff, languages, verifyText, type LanguageCode } from "./verify-languages";

const strings = (value: unknown, path = ""): [string, string][] =>
  typeof value === "string" ? [[path, value]] : Object.entries(value as object).flatMap(([key, item]) => strings(item, `${path}.${key}`));
const gaps = (value: string) => (value.match(/\{+\w+\}+/g) ?? []).sort();
const script: Record<string, RegExp> = {
  hi: /[\u0900-\u097f]/, mr: /[\u0900-\u097f]/, ta: /[\u0b80-\u0bff]/, te: /[\u0c00-\u0c7f]/, kn: /[\u0c80-\u0cff]/, ml: /[\u0d00-\u0d7f]/,
  bn: /[\u0980-\u09ff]/, bho: /[\u0900-\u097f]/,
};
const indian = languages.filter(({ code }) => code !== "en");

describe("languages", () => {
  it("offers no Indian language until a named native speaker has signed it off", () => {
    expect(languages.filter(({ signedOff }) => signedOff).map(({ code }) => code)).toEqual(["en"]);
    expect(isSignedOff("ta")).toBe(false);
    expect(isSignedOff("xx")).toBe(false);
  });

  it.each(indian.map(({ code }) => code))("has every line in %s, in its own script and with the same gaps as English", (code) => {
    for (const read of [verifyText, deliveryText, shareText, (lang: string) => Object.fromEntries(reportLabels.map((label) => [label, reportLabel(label, lang as LanguageCode)]))]) {
      const translated = Object.fromEntries(strings(read(code)));
      const english = strings(read("en"));
      expect(Object.keys(translated).sort()).toEqual(english.map(([key]) => key).sort());
      for (const [key, value] of english) {
        expect(translated[key], key).toMatch(script[code]);
        expect(gaps(translated[key]), key).toEqual(gaps(value));
      }
    }
  });

  it("falls back to English, and fills the gaps", () => {
    expect(verifyText("fr")).toEqual(verifyText("en"));
    expect(deliveryText("")).toEqual(deliveryText("en"));
    expect(verifyText("ta").results.expired).toEqual(verifyText("ta").results.ended);
    expect(fillText("From {issuer} to {name}", { issuer: "$& Institute" })).toBe("From $& Institute to {name}");
  });
});

describe("name suggestions", () => {
  it("spells common names, and builds others from their sounds", () => {
    expect(suggestName("Karthik Kumar", "ta")).toBe("கார்த்திக் குமார்");
    expect(suggestName("Anusha Reddy", "te")).toBe("అనుష రెడ్డి");
    expect(suggestName("K. Lakshmi", "kn")).toBe("K. ಲಕ್ಷ್ಮಿ");
    expect(suggestName("Vipin Nair", "ml")).toBe("വിപിൻ നായർ");
    expect(suggestName("Nandini", "ta")).toBe("நந்தினி");
    expect(suggestName("Neha Singh", "hi")).toBe("नेहा सिंह");
    expect(suggestName("Arun Kumar", "bn")).toBe("অরুণ কুমার");
    expect(suggestName("Ravi Yadav", "bho")).toBe("रवि यादव");
    expect(suggestName("Dr. Ravi", "te")).toBe("Dr. రవి");
    expect(suggestName("ரவி", "ta")).toBe("");
  });

  it("changes the name only when the issuer presses the button", () => {
    const onUse = vi.fn();
    const { container, rerender } = render(<NameSuggestion name="Arun Kumar" onUse={onUse} choices={indian} />);
    fireEvent.change(screen.getByLabelText("Write this name in"), { target: { value: "ta" } });
    expect(onUse).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Use அருண் குமார்" }));
    expect(onUse).toHaveBeenCalledExactlyOnceWith("அருண் குமார்");
    rerender(<NameSuggestion name="Arun Kumar" onUse={onUse} />);
    expect(container).toBeEmptyDOMElement(); // no language is signed off yet
  });

  it("is never used anywhere but behind those two buttons", () => {
    const code = Object.entries(import.meta.glob<string>(["/src/**/*.{ts,tsx}", "/supabase/functions/**/*.ts", "!/src/**/*.test.{ts,tsx}"], { query: "?raw", import: "default", eager: true }));
    expect(code.length).toBeGreaterThan(100);
    expect(code.filter(([, text]) => /\bsuggestName\b/.test(text)).map(([file]) => file).sort()).toEqual(["/src/components/NameSuggestion.tsx", "/src/lib/transliterate.ts"]);
  });

  it("goes through a spreadsheet 50 names at a time, and keeps what the issuer typed", () => {
    let names = ["Arun Kumar", "Arun Kumar", "ரவி", ...Array.from({ length: 60 }, (_, index) => `Priya ${String.fromCharCode(97 + index % 26)}${String.fromCharCode(97 + Math.floor(index / 26))}n`)];
    const batches: Map<string, string>[] = [];
    const list = () => <NameListSuggestion names={names} choices={indian} onUse={(changes) => { batches.push(changes); names = names.map((name) => changes.get(name) ?? name); }} />;
    const { rerender, container } = render(list());
    fireEvent.change(screen.getByLabelText("Language for names"), { target: { value: "ta" } });
    fireEvent.change(screen.getByLabelText("Arun Kumar"), { target: { value: "Arun Kumar" } }); // kept in English
    expect(batches).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: /these 50 names/ }));
    rerender(list());
    expect(batches[0].size).toBe(50);
    expect(names.slice(0, 3)).toEqual(["Arun Kumar", "Arun Kumar", "ரவி"]);
    fireEvent.click(screen.getByRole("button", { name: /these 11 names/ }));
    rerender(list());
    expect(screen.getByRole("status")).toHaveTextContent("Every name has been checked.");
    expect(names.slice(3).every((name) => /^பிரியா /.test(name))).toBe(true);
    rerender(<NameListSuggestion key="hidden" names={["Arun Kumar"]} onUse={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
});
