import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { User } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Pricing } from "@/components/landing/Pricing";
import { AuthContext } from "@/contexts/AuthContext";
import Billing from "@/pages/Billing";
import Receipt from "@/pages/Receipt";
import type { CheckoutResult } from "./razorpay-checkout";
import type { CreditOrder } from "./credit-orders";
import { creditPacks, formatRupees, workedExample } from "./pricing";
import type { CertificateUsage } from "./usage";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn(), checkout: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc, functions: { invoke: mocks.invoke } } }));
vi.mock("./razorpay-checkout", () => ({ openRazorpayCheckout: mocks.checkout }));
vi.mock("@/components/BrandingByPlan", () => ({ BrandingByPlan: () => null }));
vi.mock("@/components/Feedback", () => ({ PermittedQuotes: () => null }));

const REFUSED = "Coupons cannot be used with the launch offer. The 50% off price already applies. Remove the coupon to continue.";
const usage: CertificateUsage = { plan: "free", state: "open", free_limit: 100, free_used: 0, free_left: 100, resets_at: null, paid_left: 0, available: 100 };
let orders: CreditOrder[];
let balance: CertificateUsage;
let quote: { data: unknown; error: unknown };
const answer = (value: { data: unknown; error: unknown }) => Object.assign(Promise.resolve(value), { single: () => Promise.resolve(value) });

beforeEach(() => {
  vi.clearAllMocks();
  orders = [];
  balance = usage;
  quote = { data: null, error: null };
  mocks.rpc.mockImplementation((name: string) => answer({
    get_certificate_usage: { data: balance, error: null },
    list_my_credit_orders: { data: orders, error: null },
    list_public_certificate_coupons: { data: [{ code: "TEN", discount_percent: 10 }], error: null },
    quote_certificate_credits: quote,
  }[name] ?? { data: null, error: null }));
  // The server's side of a purchase: an order for the amount asked, then a confirmed payment.
  mocks.invoke.mockImplementation((_: string, { body }: { body: { action: string; quantity: number; amount: number } }) => Promise.resolve(body.action === "start"
    ? { data: { orderId: "order_1", amount: body.amount, keyId: "rzp_test" }, error: null } : { data: { balance: 200 }, error: null }));
  mocks.checkout.mockImplementation(({ handler }: { handler: (result: CheckoutResult) => void }) => handler({ razorpay_order_id: "order_1", razorpay_payment_id: "pay_1", razorpay_signature: "s" }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

function show(page: JSX.Element, day: string, path = "/") {
  vi.useRealTimers(); // or a second call keeps the first day
  vi.useFakeTimers({ now: Date.parse(`${day}T12:00:00+05:30`), toFake: ["Date"] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <AuthContext.Provider value={{ user: { id: "buyer", email: "accounts@institute.in" } as User, session: null, loading: false, signOut: async () => {} }}>
          <Routes><Route path="/" element={page} /><Route path="/receipt/:id" element={page} /></Routes>
        </AuthContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const started = () => mocks.invoke.mock.calls.map(([, { body }]) => body).filter(({ action }) => action === "start");
const order = (index: number, amount: number, paymentId = "pay_ABC123"): CreditOrder => ({
  id: "o1", receipt_number: 7, quantity: creditPacks[index].quantity, amount_paise: amount, coupon_code: null,
  created_at: "2027-01-20T06:00:00Z", paid_at: "2027-01-20T06:01:00Z", payment_id: paymentId, problem: null, refunds: [],
});

const prices: [string, string, string, number, string, number][] = [
  ["before the offer", "2027-01-10", "Starter", 0, "₹999", 99_900], ["before the offer", "2027-01-10", "Growth", 1, "₹3,999", 399_900], ["before the offer", "2027-01-10", "Institute", 2, "₹11,999", 1_199_900],
  ["in the offer", "2027-01-20", "Starter", 0, "₹499", 49_900], ["in the offer", "2027-01-20", "Growth", 1, "₹1,999", 199_900], ["in the offer", "2027-01-20", "Institute", 2, "₹5,999", 599_900],
];

describe("buying credits", () => {
  it.each(prices)("%s (%s), %s costs the same on every screen", async (_, day, name, index, shown, paise) => {
    show(<Pricing />, day);
    expect(screen.getAllByRole("listitem")[index].textContent).toContain(name);
    expect(screen.getAllByRole("listitem")[index].textContent).toContain(shown);
    cleanup();

    show(<Billing />, day);
    fireEvent.click(screen.getAllByRole("radio")[index]);
    expect(screen.getByText("Total payable").nextSibling?.textContent).toBe(shown);
    fireEvent.click(screen.getByRole("button", { name: "Pay securely" }));
    await waitFor(() => expect(mocks.checkout).toHaveBeenCalledOnce());
    expect(started()).toEqual([{ action: "start", quantity: creditPacks[index].quantity, amount: paise, coupon: undefined }]);
    expect(mocks.checkout.mock.calls[0][0].amount).toBe(paise);
    cleanup();

    orders = [order(index, paise)];
    show(<Receipt />, day, "/receipt/o1");
    const value = (label: string) => screen.getByText(label).nextSibling?.textContent;
    await screen.findByText("Payment receipt");
    expect(value("Total paid")).toBe(shown);
    expect(value("Item")).toBe(`${name} pack, ${creditPacks[index].quantity.toLocaleString("en-IN")} certificate credits`);
    expect(value("Paid to")).toMatch(/^Meetpass/);
    expect(value("Paid on")).toBe("20 January 2027");
    expect(value("Payment reference (payment ID)")).toBe("pay_ABC123");
    expect(value("Receipt number")).toBe("QRT-R-00007");
    expect(screen.getByText("This receipt confirms payment. It is not a GST tax invoice, and no GST was charged.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/input tax|\bITC\b|GSTIN|\+ GST|Test payment/i);
  });

  it("marks a receipt from the test stand-in, so it never reads as real money", async () => {
    orders = [order(0, 99_900, "pay_mock123")];
    show(<Receipt />, "2027-01-10", "/receipt/o1");
    expect(await screen.findByText("Test payment. No money was taken.")).toBeTruthy();
  });

  it("refuses a coupon during the offer, says why, and lets the buyer carry on without it", async () => {
    quote = { data: null, error: { code: "PT400", message: REFUSED } };
    show(<Billing />, "2027-01-20");
    expect(screen.getByText(/50% off, rounded down to the rupee\. Coupons cannot be used/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Coupon code"), { target: { value: "TEN" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect((await screen.findByRole("alert")).textContent).toBe(REFUSED);
    expect(screen.getByText("Total payable").nextSibling?.textContent).toBe("₹499");
    expect((screen.getByRole("button", { name: "Pay securely" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Coupon code"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Pay securely" }));
    await waitFor(() => expect(started()).toEqual([{ action: "start", quantity: 100, amount: 49_900, coupon: undefined }]));
  });

  it("offers coupons only while they can be used", async () => {
    show(<Billing />, "2027-01-10");
    expect(await screen.findByRole("button", { name: "TEN · 10% off" })).toBeTruthy();
    cleanup();
    show(<><Billing /><Pricing /></>, "2027-01-20");
    await screen.findByText("Free balance");
    expect(mocks.rpc.mock.calls.filter(([name]) => name === "list_public_certificate_coupons")).toHaveLength(1);
    expect(document.body.textContent).not.toContain("TEN");
  });

  it("takes one coupon off the full price outside the offer", async () => {
    quote = { data: { coupon_code: "TEN", discount_percent: 10, total_paise: 89_910 }, error: null };
    show(<Billing />, "2027-01-10");
    fireEvent.click(await screen.findByRole("button", { name: "TEN · 10% off" }));
    await screen.findByText("10% discount applied");
    expect(screen.getByText("Total payable").nextSibling?.textContent).toBe(formatRupees(89_910));
  });

  it("lets the same buyer buy a second launch pack", async () => {
    show(<Billing />, "2027-01-20");
    for (const times of [1, 2]) {
      fireEvent.click(screen.getByRole("button", { name: "Pay securely" }));
      await waitFor(() => expect(started()).toHaveLength(times));
      await waitFor(() => expect((screen.getByRole("button", { name: "Pay securely" }) as HTMLButtonElement).disabled).toBe(false));
    }
    expect(started().map(({ amount }) => amount)).toEqual([49_900, 49_900]);
    expect(screen.getByText("100 credits added.")).toBeTruthy();
  });

  it("sells Enterprise on scope, volume and support, never on price", () => {
    show(<><Pricing /><Billing /></>, "2027-01-20");
    const notes = screen.getAllByText(/For programmes of 10,000 or more certificates/).map((note) => note.textContent);
    expect(notes).toHaveLength(2);
    for (const note of notes) {
      expect(note).toMatch(/scope.*batches.*support/);
      expect(note).not.toMatch(/cheap|lowest|save|discount|offer|best price/i);
    }
  });

  it("does the sums right for 150 people", () => {
    const free = 100, people = 150, [starter] = creditPacks;
    expect(Math.ceil((people - free) / starter.quantity)).toBe(1); // so one pack is enough
    expect(workedExample("₹999")).toBe("A course with 150 people: 100 certificates are free and 50 need credits. One Starter pack of 100 covers them, so you pay ₹999 in total and keep 50 credits for next time.");
    show(<Pricing />, "2027-01-10");
    expect(screen.getByText(/A course with 150 people/).textContent).toContain("you pay ₹999 in total");
    cleanup();
    show(<Pricing />, "2027-01-20");
    expect(screen.getByText(/A course with 150 people/).textContent).toContain("you pay ₹499 in total");
  });

  it("shows free and paid balances apart, with the rules", async () => {
    balance = { ...usage, free_used: 40, free_left: 60, resets_at: "2028-01-05T00:00:00+05:30", paid_left: 500, available: 560 };
    show(<Billing />, "2027-01-20");
    const free = (await screen.findByText("Free balance")).parentElement!, paid = screen.getByText("Paid balance").parentElement!;
    expect(within(free).getByText("60 certificates")).toBeTruthy();
    expect(within(free).getByText("Resets every year. Unused ones do not carry over.")).toBeTruthy();
    expect(within(paid).getByText("500 credits")).toBeTruthy();
    expect(within(paid).getByText("Stays in your balance while your account is active.")).toBeTruthy();
    expect(screen.getByText("Starts again on 5 January 2028.")).toBeTruthy();
    expect(screen.getByText("Free certificates are used first, then paid credits. They are used only when certificates are issued. If a batch cannot be issued, none are used.")).toBeTruthy();
    expect(screen.getByText("560 certificates")).toBeTruthy();
  });

  it("says when the free year starts for someone who has issued nothing", async () => {
    show(<Billing />, "2027-01-10");
    expect(await screen.findByText("The year starts with your first certificate. Unused ones do not carry over.")).toBeTruthy();
    expect(screen.getByText("0 credits")).toBeTruthy();
  });
});
