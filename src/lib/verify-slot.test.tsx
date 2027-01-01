import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Introduction } from "@/components/ScanOffer";
import Verify from "@/pages/Verify";
import { fillText, languages, verifyText } from "./verify-languages";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

const issuer = "Sunrise Institute";
const words = { active: "Record found — compare details", ended: "Validity ended", expired: "Validity ended", revoked: "Certificate revoked", reissued: "Certificate reissued" };
type Status = keyof typeof words;
const course = { type: "offer", id: "offer-1", issuer, kind: "course", headline: "Advanced Tally", line: null, image_url: null, fee: null, starts_on: null, city: null, action: "form", phone: null, url: null };
const ours = { type: "introduction", branded: true };

let status: Status;
let offer: unknown; // what the database sends for the slot
let renewable: boolean;
let calls: string[];
let brand: object;
const record = () => ({ id: "certificate-1", serial_number: "QRT-2027-ONE", recipient_name: "Asha Rao", recipient_data: {}, status, issued_at: "2026-12-12T00:00:00Z", valid_until: null,
  organization_id: "2", org_name: issuer, org_logo_url: null, ...brand, verification_fields: [], show_qertiva: true, language: "en", branding: { org_name: issuer, org_logo_url: null } });
const events = () => rpc.mock.calls.filter(([name]) => name === "log_scan_offer").map(([, args]) => args._event);
const open = (path = "/verify/qr-code") => render(<QueryClientProvider client={new QueryClient()}><HelmetProvider><MemoryRouter initialEntries={[path]}><Routes>
  <Route path="/verify" element={<Verify />} /><Route path="/verify/:id" element={<Verify />} /></Routes></MemoryRouter></HelmetProvider></QueryClientProvider>);
const verdict = () => screen.findByText(words[status], { selector: "h3" });
const codeBox = () => screen.getByLabelText(verifyText("en").codeLabel);
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)));
const follows = (first: Element, second: Element) => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

beforeEach(() => {
  status = "active";
  offer = course;
  renewable = false;
  calls = [];
  brand = {};
  localStorage.clear();
  rpc.mockReset().mockImplementation((name: string, { _token }: { _token?: string } = {}) => {
    calls.push(name);
    const data = name === "get_certificate_verification_page" ? (_token === "no-such-code" ? [] : [record()]) : name === "verify_print_certificate" ? record()
      : name === "get_scan_offer" ? offer : name === "can_request_renewal" ? renewable : null;
    const reply = data instanceof Promise ? data : Promise.resolve({ data, error: null, status: 200 });
    return Object.assign(reply, { abortSignal: () => reply });
  });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); cleanup(); });

describe("the answer comes first", () => {
  it.each(Object.keys(words) as Status[])("%s: the first thing on the page, before the code form", async (state) => {
    status = state;
    offer = null;
    open();
    const answer = (await verdict()).closest("[aria-live]")!;
    expect(screen.getByRole("heading", { level: 1 }).parentElement).toHaveClass("sr-only"); // the only thing above it, for screen readers
    expect(answer.previousElementSibling).toHaveTextContent(/^Verify a certificate$/);
    expect(follows(answer, codeBox())).toBe(true);
    expect(answer).toHaveTextContent("Asha Rao");
  });

  it("an unknown code too", async () => {
    open("/verify/no-such-code");
    const answer = (await screen.findByText("We cannot verify this certificate")).closest("[aria-live]")!;
    expect(screen.getByRole("heading", { level: 1 }).parentElement).toHaveClass("sr-only");
    expect(follows(answer, codeBox())).toBe(true);
  });

  it("with nothing looked up, the page still starts with its heading and the form, and typing keeps its place", async () => {
    open("/verify");
    expect(screen.getByRole("heading", { level: 1 }).parentElement).not.toHaveClass("sr-only");
    const box = codeBox();
    fireEvent.change(box, { target: { value: "QRT-2027-ONE" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    await verdict();
    expect(codeBox()).toBe(box); // moved, not replaced
  });

  it("the issuer's logo, or its colour and first letter, stays beside its name", async () => {
    brand = { org_logo_url: "https://example.com/logo.png" };
    open();
    await verdict();
    const row = () => screen.getByText("Issued by").nextElementSibling!;
    expect(row().querySelector("img")).toHaveAttribute("src", "https://example.com/logo.png");
    cleanup();
    brand = { brand_primary_color: "#1D4ED8" };
    open();
    await verdict();
    expect(row()).toHaveTextContent(`S ${issuer}`);
    expect(row().querySelector("[aria-hidden]")).toHaveStyle({ backgroundColor: "#1D4ED8" });
  });

  it("holds its place while the code is looked up", () => {
    open();
    expect(document.querySelector("[aria-live]")).toHaveAttribute("aria-busy", "true");
    expect(document.querySelector("[aria-live] > [aria-hidden]")).toBeInTheDocument();
  });
});

describe("what may be in the slot", () => {
  it.each(["revoked", "reissued"] as const)("%s: nothing, and the database is not even asked", async (state) => {
    status = state;
    renewable = true;
    open();
    await verdict();
    await settle();
    expect(calls).not.toContain("get_scan_offer");
    expect(calls).not.toContain("can_request_renewal");
    expect(screen.queryByText("Advanced Tally")).toBeNull();
  });

  it.each([["an unknown code", "/verify/no-such-code", "We cannot verify this certificate"], ["a Print Desk certificate", "/verify/print-00000000-qr", words.active]])("%s: nothing", async (_, path, title) => {
    open(path);
    await screen.findByText(title);
    await settle();
    expect(calls).not.toContain("get_scan_offer");
  });

  it("active: the issuer's offer, labelled, after the certificate's own actions and outside the announced answer", async () => {
    open();
    const card = await screen.findByRole("region", { name: "Advanced Tally" });
    expect(within(card).getByText(`From ${issuer}`)).toBeInTheDocument();
    expect(follows(screen.getByText(verifyText("en").linkedIn), card)).toBe(true);
    expect(card.closest("[aria-live]")).toBeNull();
    expect(calls).not.toContain("can_request_renewal");
  });

  it("Free and Starter without an offer: Qertiva's card, with nothing on it but Qertiva's own words", async () => {
    offer = ours;
    open();
    const card = await screen.findByRole("region", { name: "From Qertiva" });
    expect(card.textContent).toBe("From QertivaIssue certificates like this with Qertiva. 100 free every year, QR verification included.Create a free account");
    expect(within(card).queryByRole("img")).toBeNull();
    const join = within(card).getByRole("link");
    expect(join).toHaveAttribute("href", "/login?mode=signup&utm_source=certificate&utm_medium=verification_page&utm_campaign=certificate-1");
    expect(join).toHaveAttribute("target", "_blank"); // the record stays open
    await waitFor(() => expect(events()).toEqual(["shown"]));
    join.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(join);
    expect(events()).toEqual(["shown", "pressed"]);
  });

  it.each(languages.map(({ code }) => code))("the card in %s: who it is from, 100 free, and a way to join", (code) => {
    render(<Introduction branded language={code} campaign="1" />);
    const text = verifyText(code).offer;
    const card = screen.getByRole("region", { name: fillText(text.from, { issuer: "Qertiva" }) });
    expect(card).toHaveTextContent(/Qertiva.*100/);
    expect(within(card).getByRole("link", { name: text.join })).toBeInTheDocument();
    if (code !== "en") expect(text.join).not.toBe(verifyText("en").offer.join);
  });

  it("from Growth upwards: one plain line that does not name Qertiva and can be closed", async () => {
    offer = { type: "introduction", branded: false };
    open();
    const line = (await screen.findByText(/^Issue certificates like this/)).closest("p")!;
    expect(line).not.toHaveTextContent("Qertiva");
    expect(screen.queryByRole("region")).toBeNull();
    expect(screen.queryByRole("link", { name: verifyText("en").offer.join })).toBeNull();
    fireEvent.click(within(line).getByRole("button", { name: "Hide" }));
    expect(line).not.toBeInTheDocument();
  });

  it.each(["ended", "expired"] as const)("%s: a way to ask the issuer for a renewal, which can be closed and is not counted as an offer", async (state) => {
    status = state;
    offer = null;
    renewable = true;
    open();
    const card = await screen.findByRole("region", { name: "Request renewal" });
    expect(within(card).getByText(`From ${issuer}`)).toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: "Hide" }));
    expect(card).not.toBeInTheDocument();
    expect(screen.getByText("Validity ended", { selector: "h3" })).toBeInTheDocument();
    expect(events()).toEqual([]);
  });

  it("switched off: empty, and the page is complete", async () => {
    offer = null;
    open();
    await verdict();
    await waitFor(() => expect(calls).toContain("get_scan_offer"));
    await settle();
    expect(document.querySelectorAll("section")).toHaveLength(0);
    expect(events()).toEqual([]);
  });

  it("an offer goes when the certificate changes while the page is open", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open();
    await screen.findByText("Advanced Tally");
    status = "ended";
    offer = null;
    renewable = true;
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(await screen.findByRole("region", { name: "Request renewal" })).toBeInTheDocument();
    expect(screen.queryByText("Advanced Tally")).toBeNull();
    status = "revoked";
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    await verdict();
    expect(document.querySelectorAll("section")).toHaveLength(0);
  });
});

describe("the slot never gets in the way", () => {
  it("closing it keeps the record, and it stays closed", async () => {
    open();
    fireEvent.click(within(await screen.findByRole("region", { name: "Advanced Tally" })).getByRole("button", { name: "Hide" }));
    expect(screen.queryByText("Advanced Tally")).toBeNull();
    expect(screen.getByText("Asha Rao")).toBeInTheDocument();
    expect(events()).toEqual(["shown", "hidden"]);
    cleanup();
    open();
    await verdict();
    await settle();
    expect(screen.queryByText("Advanced Tally")).toBeNull();
    expect(events()).toEqual(["shown", "hidden"]);
  });

  it.each([["never answers", () => new Promise(() => {})], ["fails", () => Promise.resolve({ data: null, error: { message: "down" }, status: 500 })], ["sends something broken", () => ({ ...course, starts_on: "not a date" })]])(
    "the record shows when the offer service %s", async (_, reply) => {
      vi.spyOn(console, "error").mockImplementation(() => {}); // React reports the broken card
      offer = reply();
      open();
      await verdict();
      await settle();
      expect(screen.getByText("Asha Rao")).toBeInTheDocument();
      expect(codeBox()).toBeInTheDocument();
    });

  it("nothing is fetched or counted until the visitor reaches it", async () => {
    let reach = () => {};
    vi.spyOn(window, "IntersectionObserver").mockImplementation(((seen: IntersectionObserverCallback) => {
      reach = () => seen([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
      return { observe() {}, disconnect() {} };
    }) as never);
    open();
    await verdict();
    await settle();
    expect(calls).not.toContain("get_scan_offer");
    act(() => reach());
    expect(await screen.findByText("Advanced Tally")).toBeInTheDocument();
    expect(events()).toEqual(["shown"]);
  });
});
