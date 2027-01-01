import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Pricing } from "@/components/landing/Pricing";
import { AuthContext } from "@/contexts/AuthContext";
import Billing from "@/pages/Billing";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: () => Promise.resolve({ data: [], error: null }) } }));
vi.mock("@/components/BrandingByPlan", () => ({ BrandingByPlan: () => null }));
vi.mock("@/components/Feedback", () => ({ PermittedQuotes: () => null }));

function show(page: JSX.Element, time: string) {
  vi.useFakeTimers({ now: Date.parse(time), toFake: ["Date"] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <AuthContext.Provider value={{ user: null, session: null, loading: false, signOut: async () => {} }}>{page}</AuthContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const full = ["₹999", "₹3,999", "₹11,999"];
const half = ["₹499", "₹1,999", "₹5,999"];
const days: [string, string, boolean][] = [
  ["the day before", "2027-01-18T23:59:59+05:30", false],
  ["the first day", "2027-01-19T00:00:00+05:30", true],
  ["the last day", "2027-02-18T23:59:59+05:30", true],
  ["the day after", "2027-02-19T00:00:00+05:30", false],
];

describe("the launch offer on screen", () => {
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it.each(days)("home page, %s", (_, time, offer) => {
    show(<Pricing />, time);
    const rows = screen.getAllByRole("listitem");
    for (const [index, row] of rows.slice(0, 3).entries()) {
      expect(row.textContent).toContain(full[index]);
      expect(row.textContent?.includes(half[index])).toBe(offer);
      expect(row.textContent?.includes("Launch offer until 18 Feb")).toBe(offer);
    }
    expect(rows[3].textContent).toContain("Enterprise");
    expect(rows[3].textContent).not.toMatch(/offer|launch/i);
    // The dates are announced before the offer and during it, and not after it.
    expect(Boolean(screen.queryByText(/from 19 January to 18 February 2027/))).toBe(time < "2027-02-19");
  });

  it.each(days)("credits page, %s", (_, time, offer) => {
    show(<Billing />, time);
    for (const [index, pack] of screen.getAllByRole("radio").entries()) {
      expect(within(pack.closest("label")!).getByText((offer ? half : full)[index], { selector: "strong" })).toBeTruthy();
    }
    expect(screen.getByText("Total payable").nextSibling?.textContent).toBe(offer ? "₹499" : "₹999");
    expect(document.body.textContent?.includes("Launch offer")).toBe(offer);
  });
});
