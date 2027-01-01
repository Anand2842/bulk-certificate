import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ScanOffer from "@/components/ScanOffer";
import ScanOffers from "@/components/ScanOffers";

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, from } }));

const issuer = "Sunrise Institute";
const overview = { limit: 3, plan: "growth", review: false, blocked: false, hide_introduction: false, trial: false, included: false, costs: [] as object[], courses: ["Tally"], offers: [] as object[], period: null, prices: null as object[] | null };
const live = { id: "offer-1", kind: "course", headline: "Advanced Tally", line: null, headline_b: null, line_b: null, action_b: null, phone_b: null, url_b: null, image_url: null, fee: null, starts_on: null, city: null, action: "form", phone: null, url: null,
  batch_id: null, course: null, issued_from: null, issued_to: null, shows_from: "2027-01-01T00:00:00Z", shows_until: null, status: "live", removed_reason: null, appeal: null, spend_paise: null, shown: 0, pressed: 0, leads: 0 };
let listed: object;
let onPage: object;
const draw = (page: JSX.Element) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{page}</MemoryRouter></QueryClientProvider>);
const builder = () => draw(<ScanOffers organizationId="org-1" issuer={issuer} />);
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const sent = (name: string) => rpc.mock.calls.filter(([called]) => called === name).map(([, args]) => args);
/** What a person sees: the same elements, styles and words. Only ids differ, and the preview's links lead nowhere. */
const look = (card: Element) => card.outerHTML.replace(/ (id|for|href|aria-labelledby)="[^"]*"/g, "");

beforeEach(() => {
  listed = overview;
  localStorage.clear();
  rpc.mockReset().mockImplementation((name: string) => Promise.resolve({ error: null, data: name === "list_scan_offers" ? listed : name === "save_scan_offer" ? "offer-9" : name === "get_scan_offer" ? onPage : null }));
  const rows = { data: [{ id: "batch-1", name: "January batch" }], error: null };
  const query: Record<string, unknown> = { then: (done: (value: object) => unknown) => Promise.resolve(rows).then(done) };
  for (const step of ["select", "eq", "order", "limit"]) query[step] = () => query;
  from.mockReturnValue(query);
});
afterEach(cleanup);

describe("the preview is what a visitor sees", () => {
  const ways = { form: {}, whatsapp: { phone: "919876543210" }, call: { phone: "919876543210" }, link: { url: "https://sunrise.example.in/tally" } };
  it.each(Object.entries(ways))("with the action %s, closed and opened", async (action, way) => {
    builder();
    fireEvent.click(await screen.findByRole("button", { name: "New offer" }));
    type("Headline", "Advanced Tally"); type("One line about it (optional)", "The next step."); type("Fee (optional)", "₹4,500"); type("Starts on (optional)", "2027-02-01"); type("City (optional)", "Pune");
    type("What can people do?", action);
    if ("phone" in way) type("Mobile number", way.phone);
    if ("url" in way) type("Web address", way.url);
    const preview = within(screen.getByRole("complementary", { name: "Preview" })).getByRole("region", { name: "Advanced Tally" });
    onPage = { type: "offer", id: "offer-9", issuer, kind: "course", headline: "Advanced Tally", line: "The next step.", image_url: null, fee: "₹4,500", starts_on: "2027-02-01", city: "Pune", phone: null, url: null, action, ...way };
    const page = draw(<ScanOffer certificateId="certificate-1" status="active" issuer={issuer} />);
    const card = await within(page.container).findByRole("region", { name: "Advanced Tally" });
    expect(look(preview)).toBe(look(card));
    if (action !== "form") return;
    for (const one of [preview, card]) fireEvent.click(within(one as HTMLElement).getByRole("button", { name: "Ask for details" }));
    expect(look(preview)).toBe(look(card));
    expect(within(preview).getByRole("checkbox", { name: new RegExp(issuer) })).not.toBeChecked();
  });

  it("sends nothing, whatever is pressed", async () => {
    builder();
    fireEvent.click(await screen.findByRole("button", { name: "New offer" }));
    const preview = within(screen.getByRole("complementary", { name: "Preview" }));
    fireEvent.click(preview.getByRole("button", { name: "Ask for details" }));
    for (const form of screen.getByRole("complementary", { name: "Preview" }).querySelectorAll("form")) fireEvent.submit(form);
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(["list_scan_offers"]);
  });

  it("shows either wording, and the result a renewal appears under", async () => {
    builder();
    fireEvent.click(await screen.findByRole("button", { name: "New offer" }));
    const preview = within(screen.getByRole("complementary", { name: "Preview" }));
    type("Headline", "Advanced Tally"); type("One line about it (optional)", "The next step.");
    expect(preview.queryByLabelText("Version to preview")).toBeNull();
    type("Second headline", "Tally with GST"); type("Version to preview", "b");
    expect(preview.getByRole("region", { name: "Tally with GST" })).toHaveTextContent("The next step."); // as the database does when the second line is empty
    type("Second line", "Weekend classes"); expect(preview.getByRole("region")).toHaveTextContent("Weekend classes");
    type("Second headline", ""); expect(preview.getByRole("region", { name: "Advanced Tally" })).toBeInTheDocument();
    expect(preview.getByText("Record found — compare details")).toBeInTheDocument();
    type("What is it?", "renewal"); expect(preview.getByText("Validity ended")).toBeInTheDocument();
  });
});

describe("what is saved", () => {
  it.each([["all", "", { batch_id: "", course: "" }], ["batch", "batch-1", { batch_id: "batch-1", course: "" }], ["course", "Tally", { batch_id: "", course: "Tally" }]])("for %s", async (who, value, target) => {
    builder();
    fireEvent.click(await screen.findByRole("button", { name: "New offer" }));
    type("Headline", "Free demo"); type("What is it?", "demo"); type("Which certificates", who);
    if (who === "batch") await screen.findByRole("option", { name: "January batch" });
    if (value) type(who === "batch" ? "Batch" : "Course", value);
    fireEvent.click(screen.getByRole("button", { name: "Save and publish" }));
    await waitFor(() => expect(sent("set_scan_offer_status")).toEqual([{ _id: "offer-9", _publish: true }]));
    expect(sent("save_scan_offer")[0]).toMatchObject({ _organization_id: "org-1", _offer: { kind: "demo", headline: "Free demo", action: "form", ...target } });
  });
});

describe("who can use it", () => {
  const starter = [{ level: "starter", days: 90, amount_paise: 49900 }];
  it("Free, or Starter before prices are on: the packs page, and no editor", async () => {
    listed = { ...overview, limit: 0, plan: "free" };
    builder();
    expect(await screen.findByText(/Your own offers come with the Growth plan and above/)).toBeInTheDocument();
    for (const name of ["New offer", "Pay"]) expect(screen.queryByRole("button", { name })).toBeNull();
  });

  it("Starter with prices on: only its own price", async () => {
    listed = { ...overview, limit: 0, plan: "starter", prices: starter };
    builder();
    expect((await screen.findAllByRole("option")).map((option) => option.textContent)).toEqual(["Starter, 90 days: ₹499"]);
    expect(screen.queryByRole("button", { name: "New offer" })).toBeNull();
  });

  it("after the add-on ends: an offer can be paused, but not edited or published", async () => {
    listed = { ...overview, limit: 0, prices: starter, offers: [live, { ...live, id: "offer-2", headline: "Old one", status: "paused" }] };
    builder();
    expect(await screen.findByText(/Your offers are not showing/)).toBeInTheDocument();
    expect(screen.getAllByText(/Not showing/)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
    for (const name of ["Edit", "Publish"]) expect(screen.queryByRole("button", { name })).toBeNull();
  });
});
