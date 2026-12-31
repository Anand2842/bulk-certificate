import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen, waitFor } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Verify from "@/pages/Verify";
import { certificateVerdict, compareDetails } from "./verdict";
import { languages, verifyText } from "./verify-languages";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/lib/scan-log", () => ({ logScan: vi.fn() }));
vi.mock("@/components/ScanOffer", () => ({ default: () => null }));

const files = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? files(join(folder, entry.name)) : [join(folder, entry.name)]);

/** A copied QR code opens the original record, so no scan can say that the paper in someone's hand is genuine. */
describe("verification wording", () => {
  beforeEach(() => rpc.mockReset());

  it.each([
    ["active", "Record found — compare details", "Active"],
    ["revoked", "Certificate revoked", "Revoked"],
    ["ended", "Validity ended", "Validity ended"],
    ["expired", "Validity ended", "Validity ended"],
    ["reissued", "Certificate reissued", "Certificate reissued"],
  ])("shows the record, its status and the instruction to compare: %s", async (status, title, state) => {
    rpc.mockResolvedValue({ data: [{ id: "1", serial_number: "QRT-1", recipient_name: "Asha Rao", recipient_data: {}, status, issued_at: "2026-12-12T00:00:00Z",
      organization_id: "2", org_name: "Sunrise Institute", org_logo_url: null, verification_fields: [], show_qertiva: true, language: "en" }], error: null });
    const { container } = render(<HelmetProvider><MemoryRouter initialEntries={["/verify/token-1"]}><Routes><Route path="/verify/:id" element={<Verify />} /></Routes></MemoryRouter></HelmetProvider>);
    await waitFor(() => expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent(title));
    expect(screen.getByText("Status").nextElementSibling).toHaveTextContent(state);
    expect(screen.getByText(compareDetails)).toBeInTheDocument();
    for (const value of ["Asha Rao", "Sunrise Institute", "12 December 2026", "QRT-1"]) expect(container).toHaveTextContent(value);
    expect(container.textContent).not.toMatch(/genuine|authentic/i);
  });

  it("says the same in the quick first answer as on the page", () => {
    const { results, states, compare } = verifyText("en");
    expect(compareDetails).toBe(compare);
    for (const status of ["active", "revoked", "ended", "expired", "reissued"] as const) {
      const { title, text, state } = certificateVerdict(status);
      expect({ title, text }).toEqual(results[status]);
      expect(state).toBe(status === "active" || status === "revoked" ? states[status] : title);
    }
  });

  it("calls no certificate genuine in any language", () => {
    const genuine = /genuine|authentic|असली|खरे|உண்மையான|అసలైన|ಅಸಲಿ|യഥാർത്ഥ/i;
    for (const { code } of languages) expect(JSON.stringify(verifyText(code)), code).not.toMatch(genuine);
  });

  it("keeps the claim out of everything customers read", () => {
    const claim = /\bgenuine\b|\bauthentic(ity)?\b|100% ?verified|verified (certificate|original|real)|certificate is (real|valid|original)|(tamper|forgery|fraud)[- ]?proof|(can't|cannot) be (forged|faked|copied)/i;
    const sources = ["src", "api", "public", "supabase/functions"].flatMap(files).filter((file) => /\.(tsx?|json|html|txt|csv|svg)$/.test(file) && !/\.test\.|-OFL\.txt$/.test(file));
    expect(sources.length).toBeGreaterThan(100);
    for (const file of [...sources, "index.html", "README.md"]) expect(readFileSync(file, "utf8").match(claim)?.[0], file).toBeUndefined();
  });
});
