import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { UsageMeter } from "@/components/UsageMeter";
import type { CertificateUsage } from "./usage";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: null }) }));
afterEach(cleanup);

const show = (changes: Partial<CertificateUsage>) => render(<MemoryRouter><UsageMeter usage={{
  plan: "free", state: "open", free_limit: 100, free_used: 0, free_left: 100, resets_at: "2028-01-19T06:00:00Z", paid_left: 0, available: 100, ...changes }} /></MemoryRouter>);

it.each([[99, "1 free certificate left this year."], [100, "You have used all 100 free certificates for this year."]])("after %i free certificates, says so and offers credits", (free_used, words) => {
  show({ free_used, free_left: 100 - free_used, available: 100 - free_used });
  expect(screen.getByRole("status")).toHaveTextContent(words);
  expect(screen.getByRole("link", { name: "Buy credits" })).toHaveAttribute("href", "/billing");
});

it("tells an account being checked the number it can really use", () => {
  show({ state: "review", free_limit: 25, free_left: 25, available: 25 });
  expect(screen.getByRole("status")).toHaveTextContent("You can issue 25 free certificates for now.");
});
