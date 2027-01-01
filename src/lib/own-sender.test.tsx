import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import EmailSettings from "@/components/EmailSettings";

const rpc = vi.hoisted(() => vi.fn());
const callFunction = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/lib/edge-function", () => ({ callFunction }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const records = [{ type: "TXT", name: "send.mail", value: "v=spf1 include:test ~all", status: "verified" }, { type: "MX", name: "send.mail", value: "feedback.test", priority: 10, status: "pending" }];
const sender = { domain: "mail.asha.in", local_part: "office", status: "pending", records, tested_at: null, stopped_at: null };
async function show(changes: object | null, plan = "growth") {
  rpc.mockImplementation((name: string) => Promise.resolve({ error: null, data: name === "get_features" ? { email_senders: true, email_automations: true } : { plan, suspended: null, sender: changes && { ...sender, ...changes } } }));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><EmailSettings organizationId="org" /></QueryClientProvider>);
  await screen.findByRole("heading", { name: "Send from your own address" });
}
const current = () => document.querySelector("[aria-current=step] h3")?.textContent;

it.each([
  ["no address yet", null, "1. Choose an address", null],
  ["waiting", {}, "2. Add the DNS records", "Waiting for your DNS records"],
  ["wrong records", { status: "failed" }, "2. Add the DNS records", "The records are not right yet"],
  ["stopped after it worked", { status: "failed", stopped_at: "2027-01-01T00:00:00Z" }, "2. Add the DNS records", "Stopped working. The records are missing or changed"],
  ["ready, not tested", { status: "verified" }, "4. Send yourself a test", "Ready"],
  ["ready and tested", { status: "verified", tested_at: "2027-01-01T00:00:00Z" }, undefined, "Ready"],
])("shows the next step and where emails go from: %s", async (_state, changes, step, words) => {
  await show(changes);
  expect(current()).toBe(step);
  if (!words) return;
  const status = screen.getByText(words, { selector: "strong" }).parentElement;
  expect(status).toHaveTextContent(words === "Ready" ? "Emails go from this address." : "Emails go from our address for now.");
  expect(screen.queryByRole("button", { name: "Send me a test" }) !== null).toBe(words === "Ready");
  expect(screen.queryByRole("button", { name: "Check now" }) !== null).toBe(words !== "Ready");
});

it("says which record was seen, and why an address was refused", async () => {
  await show({});
  const [, first, second] = screen.getAllByRole("row");
  expect(first).toHaveTextContent("Found"); expect(second).toHaveTextContent("Not found yet"); expect(second).toHaveTextContent("10");
  callFunction.mockRejectedValueOnce(new Error("Use a subdomain, such as office@mail.asha.in."));
  fireEvent.change(screen.getByLabelText("Address"), { target: { value: "office@asha.in" } });
  fireEvent.click(screen.getByRole("button", { name: "Change address" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Use a subdomain"));
});

it.each(["free", "starter"])("is closed on the %s plan, which still sends from our address", async (plan) => {
  await show(null, plan);
  expect(screen.getByText("This comes with the Growth plan. Your emails go from our address.")).toBeInTheDocument();
  expect(screen.queryByLabelText("Address")).toBeNull(); expect(screen.queryByLabelText("Office address (optional)")).toBeNull();
});
