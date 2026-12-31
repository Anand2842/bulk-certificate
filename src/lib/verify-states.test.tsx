import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Verify from "@/pages/Verify";
import { lookupCode } from "./verdict";
import { verifyText } from "./verify-languages";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/components/ScanOffer", () => ({ default: () => null }));

const states = [
  ["active", "Record found — compare details", "Active"],
  ["ended", "Validity ended", "Validity ended"],
  ["expired", "Validity ended", "Validity ended"],
  ["revoked", "Certificate revoked", "Revoked"],
  ["reissued", "Certificate reissued", "Certificate reissued"],
] as const;
const qr = (status: string) => `${status}-qr`;
const number = (status: string) => `QRT-2026-${status.toUpperCase()}`;
const digital = (status: string) => ({ id: `id-${status}`, serial_number: number(status), recipient_name: "Asha Rao", recipient_data: {}, status, issued_at: "2026-12-12T00:00:00Z", valid_until: null,
  organization_id: "2", org_name: "Sunrise Institute", org_logo_url: null, verification_fields: [], show_qertiva: true, language: "en" });
const printed = (status: string) => ({ ...digital(status), id: `print-id-${status}`, serial_number: `PRINT-${status.toUpperCase()}`, branding: { org_name: "Sunrise Institute", org_logo_url: null } });

// Answers like the database: a digital certificate by its QR code or its number, a Print Desk one the same way.
let offline = false;
let limited = false; // The network has typed too many wrong codes. Only QR codes are answered: an empty 429 for the rest.
const answer = (name: string, token: string) => {
  if (name === "log_certificate_verification") return { data: null, error: null };
  if (offline) return { data: null, error: { message: "offline" } };
  if (limited && !token.endsWith("-qr")) return { data: null, error: name === "verify_print_certificate" ? null : [], status: 429 };
  if (name === "verify_print_certificate") return { data: states.map(([s]) => s).filter((s) => [`PRINT-${s.toUpperCase()}`, `print-0000000${states.findIndex(([x]) => x === s)}-qr`].includes(token)).map(printed)[0] ?? null, error: null };
  return { data: states.map(([s]) => s).filter((s) => [qr(s), number(s)].includes(token)).map(digital), error: null };
};
const page = (path: string) => render(<HelmetProvider><MemoryRouter initialEntries={[path]}><Routes><Route path="/verify" element={<Verify />} /><Route path="/verify/:id" element={<Verify />} /></Routes></MemoryRouter></HelmetProvider>);
const type = (code: string) => { fireEvent.change(screen.getByRole("textbox"), { target: { value: code } }); fireEvent.click(screen.getByRole("button", { name: "Verify" })); };
const result = async (level = 3) => { const heading = await screen.findByRole("heading", { level }); return heading.closest("[aria-live]")!.textContent!; };
const counted = () => rpc.mock.calls.filter(([name]) => name === "log_certificate_verification").map(([, args]) => [args._token, args._typed]);

beforeEach(() => {
  offline = false;
  limited = false;
  rpc.mockReset().mockImplementation((name: string, { _token }: { _token: string }) => {
    const reply = Promise.resolve(answer(name, _token));
    return Object.assign(reply, { abortSignal: () => reply });
  });
});
afterEach(() => { vi.useRealTimers(); cleanup(); });

describe("a scan and a typed code give the same answer", () => {
  it.each(states)("%s", async (status, title, state) => {
    page(`/verify/${qr(status)}`);
    const scanned = await result();
    expect(scanned).toContain(title);
    expect(screen.getByText("Status").nextElementSibling).toHaveTextContent(state);
    expect(scanned).toContain("Asha Rao");
    cleanup();
    page("/verify");
    type(number(status).toLowerCase());
    expect(await result()).toBe(scanned);
    await waitFor(() => expect(counted()).toEqual([[qr(status), false], [number(status), true]]));
  });

  it.each(states.map(([status, title], index) => [status, title, index] as const))("Print Desk: %s", async (status, title, index) => {
    page(`/verify/print-0000000${index}-qr`);
    const scanned = await result();
    expect(scanned).toContain(title);
    cleanup();
    page("/verify");
    type(`print-${status}`);
    expect(await result()).toBe(scanned);
  });

  it("an unknown code", async () => {
    page("/verify/no-such-code");
    const scanned = await result(2);
    expect(scanned).toContain("We cannot verify this certificate");
    cleanup();
    page("/verify");
    type("QRT-2026-NOPE");
    expect(await result(2)).toBe(scanned);
  });

  it("a number however it was copied", () => {
    for (const copied of ["QRT-2026-4C72915D77104281", " qrt-2026-4c72915d77104281\n", "QRT-2026-4C72 915D 7710 4281", "QRT–2026–4C72915D77104281", "QRT - 2026 - 4C72915D77104281",
      "https://qertiva.vercel.app/verify/QRT-2026-4C72915D77104281"]) expect(lookupCode(copied), copied).toBe("QRT-2026-4C72915D77104281");
    expect(lookupCode("0a1b2c3d4e5f60718293a4b5c6d7e8f9")).toBe("0a1b2c3d4e5f60718293a4b5c6d7e8f9");
    expect(lookupCode("https://qertiva.vercel.app/verify/0a1b2c3d4e5f60718293a4b5c6d7e8f9?utm_source=x")).toBe("0a1b2c3d4e5f60718293a4b5c6d7e8f9");
  });
});

describe("opening a result counts once", () => {
  it("when the visitor presses Verify again, or types the number of the certificate they scanned", async () => {
    page(`/verify/${qr("active")}`);
    await result();
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    await result();
    type(number("active"));
    await result();
    expect(counted()).toEqual([[qr("active"), false]]);
    type(number("revoked"));
    await waitFor(() => expect(counted()).toEqual([[qr("active"), false], [number("revoked"), true]])); // another certificate is another check
  });

  it("when an unknown code is tried again", async () => {
    page("/verify/no-such-code");
    await result(2);
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    await result(2);
    expect(counted()).toEqual([["no-such-code", false]]);
  });

  it("while the page keeps itself up to date", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    page(`/verify/${qr("active")}`);
    await result();
    await act(() => vi.advanceTimersByTimeAsync(95_000));
    expect(rpc.mock.calls.filter(([name]) => name === "get_certificate_verification_page").length).toBeGreaterThan(3);
    expect(counted()).toHaveLength(1);
  });

  it("after a lost connection, and not before", async () => {
    offline = true;
    page(`/verify/${qr("ended")}`);
    await result(2);
    expect(counted()).toEqual([]);
    offline = false;
    fireEvent.click(screen.getByRole("button", { name: verifyText("en").retry }));
    expect(await result()).toContain("Validity ended");
    await waitFor(() => expect(counted()).toEqual([[qr("ended"), false]]));
  });
});

describe("after too many wrong typed codes", () => {
  const { title, text } = verifyText("en").results.tooMany;

  it.each([["a right code", number("active")], ["a wrong code", "QRT-2026-NOPE"], ["a Print Desk code", "PRINT-ACTIVE"]])("%s gets the calm message, not an answer", async (_, code) => {
    limited = true;
    page("/verify");
    type(code);
    const shown = await result(2);
    expect(shown).toBe(title + text);
    expect(shown).toContain("scan the QR code on the certificate, which still works");
    expect(counted()).toEqual([]); // no result was opened
  });

  it.each([["digital", qr("active")], ["Print Desk", "print-00000000-qr"]])("a %s QR code still opens its record", async (_, code) => {
    limited = true;
    page(`/verify/${code}`);
    expect(await result()).toContain("Asha Rao");
    expect(screen.queryByText(title)).toBeNull();
  });

  it("the first, quick lookup is understood too", async () => {
    window.earlyLookup = { token: number("active"), answer: Promise.resolve({ data: null, error: [], status: 429 }) };
    page(`/verify/${number("active")}`);
    expect(await result(2)).toBe(title + text);
  });
});
