import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CertificateReport from "@/components/CertificateReport";
import { Introduction } from "@/components/ScanOffer";
import Login from "@/pages/Login";

const { rpc, signUp } = vi.hoisted(() => ({ rpc: vi.fn(), signUp: vi.fn() }));
const list = { select: () => list, eq: () => list, order: () => list, limit: () => Promise.resolve({ data: [] }) };
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, auth: { signUp }, from: () => list } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("@/lib/features", () => ({ useFeatures: () => ({}) }));

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); window.history.replaceState(null, "", "/"); });

describe("a sign-up is traced to the certificate", () => {
  const remember = readFileSync("index.html", "utf8").match(/<script>([\s\S]*?)<\/script>/)![1];
  const visit = (address: string) => { window.history.replaceState(null, "", address); new Function(remember)(); };
  const cardLink = () => {
    render(<Introduction branded campaign="certificate-1" />);
    const address = screen.getByRole("link").getAttribute("href")!;
    cleanup();
    return address;
  };
  const join = async () => {
    signUp.mockReset().mockResolvedValue({ data: { session: null }, error: null });
    render(<MemoryRouter initialEntries={[window.location.pathname + window.location.search]}><Login /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Create an account" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/name/i), { target: { value: "New Issuer" } });
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: "new@example.com" } });
    fireEvent.change(screen.getByLabelText(/password/i, { selector: "input" }), { target: { value: "long-enough-1" } });
    fireEvent.submit(screen.getByLabelText(/email/i).closest("form")!);
    await waitFor(() => expect(signUp).toHaveBeenCalledOnce());
    return signUp.mock.calls[0][0].options.data;
  };
  const fromCard = { utm_source: "certificate", utm_medium: "verification_page", utm_campaign: "certificate-1" };

  it("from the card straight to the form", async () => {
    visit(cardLink());
    expect(await join()).toEqual({ ...fromCard, full_name: "New Issuer" });
  });

  it("after looking around first", async () => {
    visit(cardLink());
    visit("/pricing");
    visit("/login?mode=signup");
    expect(await join()).toMatchObject(fromCard);
  });

  it("but someone an advert brought first stays with the advert", async () => {
    visit("/free-certificates?utm_source=advert");
    visit(cardLink());
    expect(await join()).toEqual({ utm_source: "advert", full_name: "New Issuer" });
  });
});

describe("what the issuer is told", () => {
  let counts: unknown;
  const report = () => {
    rpc.mockReset().mockImplementation((name: string) => {
      const reply = Promise.resolve({ data: name === "get_introductions" ? counts : name === "get_certificate_journey" ? { full: false, issued: 5, scans: 9, shares: 1 } : null, error: null });
      return Object.assign(reply, { abortSignal: () => reply });
    });
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CertificateReport organizationId="1" issuer="Sunrise Institute" /></MemoryRouter></QueryClientProvider>);
  };
  const section = () => screen.findByRole("region", { name: "Introductions to Qertiva" });

  it("gives three totals", async () => {
    counts = { shown: 1200, pressed: 40, joined: 7 };
    report();
    expect((await section()).querySelector("dl")).toHaveTextContent("Card seen1,200Button pressed40Joined Qertiva7");
  });

  it("does not say when only one or two joined", async () => {
    counts = { shown: 12, pressed: 2, joined: null };
    report();
    expect(within(await section()).getByText("Fewer than 3")).toBeInTheDocument();
  });

  it.each([[{ shown: 0, pressed: 0, joined: null }], [null]])("says nothing when there is nothing to count (%j)", async (none) => {
    counts = none;
    report();
    await screen.findByText("Scans");
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("get_introductions", { _organization_id: "1" }));
    expect(screen.queryByText("Introductions to Qertiva")).toBeNull();
  });
});
