import { readdirSync, readFileSync } from "node:fs";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Enquiries from "@/components/Enquiries";
import ScanOffer from "@/components/ScanOffer";
import ScanOffers from "@/components/ScanOffers";
import { OfferQueue } from "@/components/SupportPanels";
import { offerRules } from "@/lib/scan-offer";

const { rpc, from, saveFile } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), saveFile: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, from } }));
vi.mock("@/lib/certificate-download", () => ({ saveCertificateFile: saveFile }));

const offer = { id: "offer-1", kind: "course", headline: "Advanced Tally", line: null, headline_b: null, line_b: null, action_b: null, phone_b: null, url_b: null, image_url: null, fee: null, starts_on: null, city: null, action: "form", phone: null, url: null,
  batch_id: null, course: null, issued_from: null, issued_to: null, shows_from: "2027-01-01T00:00:00Z", shows_until: null, status: "live", removed_reason: null, appeal: null, spend_paise: null, shown: 400, pressed: 40, leads: 30 };
const overview = { limit: 3, plan: "growth", review: false, blocked: false, hide_introduction: false, trial: false, included: false, costs: [] as object[], courses: [], offers: [] as object[], period: null, prices: null as object[] | null };
const side = { shown: 200, pressed: 20, answered: 10, leads: 12, admitted: 1 };
const results = { compares: true, judged: "answered", since: "2027-01-01T00:00:00Z", enough: true, winner: null as string | null, cost_per_lead_paise: null, statuses: { new: 30 }, sides: { a: side, b: { ...side, answered: 30, leads: 31 } } };
const lead = (n: number, over = {}) => ({ id: `lead-${n}`, created_at: new Date(Date.UTC(2027, 0, 1) - n * 1000).toISOString(), name: `Person ${n}`, phone: "919876543210", status: "new", doubtful: false, offer_id: "offer-1", headline: "Advanced Tally", variant: "a", consent: "I agree that Sunrise may contact me about this", serial_number: "QRT-1", batch: "January", course: "Tally", history: [], ...over });
let answers: Record<string, unknown>;
const draw = (page: JSX.Element) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{page}</MemoryRouter></QueryClientProvider>);
const offers = (over: object) => { answers.list_scan_offers = { ...overview, ...over }; draw(<ScanOffers organizationId="org-1" issuer="Sunrise" />); };
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const sent = (name: string) => rpc.mock.calls.filter(([called]) => called === name).map(([, args]) => args);

beforeEach(() => {
  answers = {};
  localStorage.clear();
  saveFile.mockReset();
  rpc.mockReset().mockImplementation((name: string, args: object) => { const data = answers[name]; return Promise.resolve(data instanceof Error ? { data: null, error: data } : { error: null, data: typeof data === "function" ? data(args) : data ?? null }); });
  const query: Record<string, unknown> = { then: (done: (value: object) => unknown) => Promise.resolve({ data: [], error: null }).then(done) };
  for (const step of ["select", "eq", "order", "limit"]) query[step] = () => query;
  from.mockReturnValue(query);
});
afterEach(() => { vi.useRealTimers(); cleanup(); });

describe("free time and price (F5)", () => {
  it.each([["trial", "Try Growth offers free for 30 days"], ["included", "Start the 90 days included with your plan"]])("%s is started with a button", async (key, label) => {
    offers({ [key]: true, limit: 0, prices: [{ level: "growth", days: 90, amount_paise: 99900 }] });
    fireEvent.click(await screen.findByRole("button", { name: label }));
    await waitFor(() => expect(sent("start_offer_trial")).toEqual([{ _organization_id: "org-1" }]));
    expect(screen.getByText(/once for each account/)).toBeInTheDocument();
    expect(screen.getByText("You pay once. It does not renew by itself. Codes and the launch offer do not apply.")).toBeInTheDocument();
  });
  it("neither shows once it is used, or to a blocked workspace", async () => {
    offers({ trial: true, blocked: true, limit: 0 });
    expect(await screen.findByText(/switched off for this workspace/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Try Growth|Start the 90/ })).toBeNull();
  });
  it.each([["trial", "Your free trial runs until 31 January 2027."], ["included", "The time included with your plan runs until 31 January 2027."], ["paid", "Your Growth offers run until 31 January 2027."]])("says what runs: %s", async (source, words) => {
    offers({ period: { source, level: "growth", ends_at: "2027-01-31T06:00:00Z" } });
    expect(await screen.findByText(words)).toBeInTheDocument();
  });
});

describe("checks (F6)", () => {
  it("says who checks, how long it takes, and what is refused, in the database's own words", async () => {
    offers({ review: true });
    expect(await screen.findByText(/A person checks your first offers before they go live, within 1 working day\. Once one has been live/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "New offer" }));
    for (const rule of offerRules) expect(screen.getByText(rule)).toBeInTheDocument();
    const latest = readdirSync("supabase/migrations").filter((name) => name.endsWith(".sql")).sort().map((name) => readFileSync(`supabase/migrations/${name}`, "utf8")).filter((sql) => sql.includes("FUNCTION public.offer_problem(")).at(-1)!;
    expect([...latest.matchAll(/THEN '(An offer cannot [^']+)'/g)].map(([, rule]) => rule)).toEqual(offerRules);
  });
  it("an approval names the version that was read, and any offer of an organisation can be taken down", async () => {
    answers.support_offer_queue = [{ ...offer, organization_id: "org-1", org_name: "Sunrise", removed_before: 0, updated_at: "2027-01-01T10:00:00.123456+00:00", reports: [], action_b: "whatsapp", phone_b: "919876543210",
      history: [{ status: "review", headline: "Advanced Tally", reason: null, who: "owner@example.in", at: "2027-01-01T10:00:00Z" }, { status: "live", headline: "Advanced Tally", reason: null, who: null, at: "2027-01-01T11:00:00Z" }] }];
    draw(<OfferQueue organizationId="org-1" />);
    const panel = within(await screen.findByRole("region", { name: "Offers" }));
    expect(sent("support_offer_queue")).toEqual([{ _organization_id: "org-1" }]);
    expect(await panel.findByText("Second version: whatsapp · 919876543210")).toBeInTheDocument();
    expect(panel.getByText(/review · Advanced Tally · owner@example.in/)).toBeInTheDocument();
    fireEvent.change(panel.getByLabelText("Decision"), { target: { value: "remove" } }); fireEvent.change(panel.getByLabelText("Reason"), { target: { value: "Complaint by phone" } });
    fireEvent.click(panel.getByRole("button", { name: "Decide" }));
    await waitFor(() => expect(sent("support_decide_offer")).toEqual([{ _id: "offer-1", _allow: false, _reason: "Complaint by phone", _seen: "2027-01-01T10:00:00.123456+00:00" }]));
  });
  it("an offer that is taken down leaves a page that is already open; a dropped connection does not remove it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const shown = { type: "offer", issuer: "Sunrise", ...offer };
    answers.get_scan_offer = shown;
    draw(<ScanOffer certificateId="certificate-1" status="active" issuer="Sunrise" />);
    fireEvent.click(await screen.findByRole("button", { name: "Ask for details" }));
    type("Your name", "Asha");
    answers.get_scan_offer = new Error("Failed to fetch");
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    answers.get_scan_offer = { ...shown };
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(sent("get_scan_offer")).toHaveLength(3);
    expect(screen.getByLabelText("Your name")).toHaveValue("Asha"); // what was typed is still there
    expect(sent("log_scan_offer").filter(({ _event }) => _event === "shown")).toHaveLength(1);
    answers.get_scan_offer = null;
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(screen.queryByText("Advanced Tally")).toBeNull();
  });
});

describe("comparing and costs (F7)", () => {
  const open = async (data: object, over: object = {}) => {
    answers.get_offer_results = { ...results, ...data };
    offers({ offers: [{ ...offer, headline_b: "Tally with GST", ...over }] });
    const summary = await screen.findByText("Results"), box = summary.closest("details")!;
    box.open = true; fireEvent(box, new Event("toggle"));
    return within(await screen.findByRole("table"));
  };
  it("a winner comes with its chance of being wrong", async () => {
    const table = await open({ winner: "b" });
    expect(table.getAllByRole("row")[2]).toHaveTextContent(/Tally with GST.*15\.0%$/);
    expect(screen.getByText(/“Tally with GST” is doing better/)).toBeInTheDocument();
    expect(screen.getByText(/likely, not certain.*once in 100 comparisons, and about 7 times in 100 if you look every day/)).toBeInTheDocument();
  });
  it("no winner is named too early, or when the sides are close", async () => {
    await open({ enough: false });
    expect(screen.getByText(/too early to choose.*100 certificates, with 20 answers/)).toBeInTheDocument();
    cleanup();
    await open({});
    expect(screen.getByText(/no clear difference yet/)).toBeInTheDocument();
    expect(screen.queryByText(/likely, not certain/)).toBeNull();
  });
  it("two different buttons are judged by presses, and the page says why", async () => {
    const table = await open({ judged: "pressed" }, { headline_b: null, action_b: "whatsapp", phone_b: "919876543210" });
    expect(table.getByRole("rowheader", { name: "Advanced Tally · Chat on WhatsApp" })).toBeInTheDocument();
    expect(table.getAllByRole("row")[1]).toHaveTextContent(/10\.0%$/);
    expect(screen.getByText(/cannot see what happens in a chat/)).toBeInTheDocument();
  });
  it("the second button is previewed and saved", async () => {
    answers.save_scan_offer = "offer-9";
    offers({});
    fireEvent.click(await screen.findByRole("button", { name: "New offer" }));
    type("Headline", "Advanced Tally"); type("Second button", "whatsapp"); type("Second mobile number", "919876543210");
    const preview = within(screen.getByRole("complementary", { name: "Preview" }));
    expect(preview.getByRole("button", { name: "Ask for details" })).toBeInTheDocument();
    type("Version to preview", "b");
    expect(preview.getByRole("region", { name: "Advanced Tally" })).toHaveTextContent("WhatsApp"); expect(preview.queryByRole("button", { name: "Ask for details" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save and publish" }));
    await waitFor(() => expect(sent("save_scan_offer")[0]).toMatchObject({ _offer: { action: "form", action_b: "whatsapp", phone_b: "919876543210", url_b: "" } }));
  });
  it("what was paid, beside the enquiries of that time", async () => {
    offers({ costs: [{ source: "paid", starts_at: "2027-01-31T06:00:00Z", ends_at: "2027-05-01T06:00:00Z", paid_paise: 99900, leads: 14, doubtful: 3, admitted: 2 }, { source: "trial", starts_at: "2027-01-01T06:00:00Z", ends_at: "2027-01-31T06:00:00Z", paid_paise: 0, leads: 0, doubtful: 0, admitted: 0 }] });
    const [, paid, free] = within(await screen.findByRole("table")).getAllByRole("row").map((row) => [...row.children].map((cell) => cell.textContent));
    expect(paid).toEqual(["31 January 2027 to 1 May 2027", "₹999", "14 (3 to check)", "₹71.36", "2", "₹499.50"]);
    expect(free).toEqual(["1 January 2027 to 31 January 2027 (free)", "₹0", "0", "—", "0", "—"]);
  });
});

it("the file has every enquiry once, past the first page, with its version and id", async () => {
  const all = Array.from({ length: 1203 }, (_, n) => lead(n, n === 1 ? { variant: "b", doubtful: true } : n === 2 ? { offer_id: null, headline: "Request to renew" } : {}));
  // The first page holds two more than usual, because three enquiries share one time.
  all[501].created_at = all[500].created_at = all[499].created_at;
  answers.list_scan_leads = ({ _before }: { _before?: string }) => { const rest = all.filter(({ created_at }) => !_before || created_at < _before); return rest.slice(0, _before ? 500 : 502); };
  draw(<Enquiries organizationId="org-1" />);
  await screen.findByText("Person 0");
  fireEvent.click(screen.getByRole("button", { name: "Save as CSV" }));
  expect(await screen.findByText("Saved 1,203 enquiries.")).toBeInTheDocument();
  const rows = (await new Promise<string>((done) => { const reader = new FileReader(); reader.onload = () => done(String(reader.result)); reader.readAsText(saveFile.mock.calls[0][0] as Blob); })).trim().split("\r\n");
  expect(rows[0]).toMatch(/Agreed to,Check this number,Version,Enquiry ID$/);
  expect(new Set(rows.slice(1).map((row) => row.split(",").at(-1))).size).toBe(1203);
  expect(rows[1]).toMatch(/,,First,lead-0$/); expect(rows[2]).toMatch(/,Yes,Second,lead-1$/); expect(rows[3]).toMatch(/,,,lead-2$/);
}, 20_000);
