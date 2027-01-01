import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Verify from "@/pages/Verify";
import { languages, shownLanguage, verifyText } from "./verify-languages";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

const indian = languages.filter(({ code }) => code !== "en");
let row: Record<string, unknown>;
/** What the offer card shows for each state: the institute's offer with its form, Qertiva's card, and nothing on a certificate that is no longer valid. */
const offers: Record<string, object> = {
  active: { type: "offer", id: "o", issuer: "SUNRISE", headline: "TALLY", line: null, fee: null, starts_on: "2027-08-05", city: null, image_url: null, action: "form" },
  ended: { type: "introduction", branded: true },
};

/** The words on the page for one certificate, as a scanner reads them. */
async function read(language: string, status: string) {
  row = { id: "1", serial_number: "QRT-1", recipient_name: "ASHA", recipient_data: {}, status, issued_at: "2026-12-12T00:00:00Z", valid_until: null, organization_id: "2", org_name: "SUNRISE", org_logo_url: null, verification_fields: [], show_qertiva: true, language };
  localStorage.clear();
  render(<QueryClientProvider client={new QueryClient()}><HelmetProvider><MemoryRouter initialEntries={["/verify/token-qr"]}><Routes><Route path="/verify/:id" element={<Verify />} /></Routes></MemoryRouter></HelmetProvider></QueryClientProvider>);
  const heading = (await screen.findByRole("heading", { level: 3, name: (name) => Object.values(verifyText(language).results).concat(Object.values(verifyText("en").results)).some((result) => result.title === name) })).textContent;
  const card = verifyText(shownLanguage(language)).offer;
  if (status === "active") fireEvent.click(await screen.findByRole("button", { name: card.details }));
  if (status === "ended") await screen.findByRole("link", { name: card.join });
  const words = document.body.textContent!;
  cleanup();
  return { heading, words };
}

beforeEach(() => {
  rpc.mockReset().mockImplementation((name: string) => {
    const reply = Promise.resolve({ data: name === "get_certificate_verification_page" ? [row] : name === "get_scan_offer" ? offers[String(row.status)] : null, error: null });
    return Object.assign(reply, { abortSignal: () => reply });
  });
});
beforeEach(() => { for (const language of indian) language.signedOff = false; });
afterEach(() => { cleanup(); for (const language of indian) language.signedOff = true; });

describe.each(indian)("the verification page in $name", (language) => {
  it("is the English page, with nothing of the other language in it, until the language is signed off", async () => {
    for (const status of ["active", "ended", "revoked", "reissued"]) {
      const { heading, words } = await read(language.code, status);
      expect({ heading, words }).toEqual(await read("en", status));
      expect(words).not.toMatch(/[\u0900-\u0d7f]/);
    }
  });

  it("gives every verdict in the language once it is signed off", async () => {
    language.signedOff = true;
    for (const status of ["active", "ended", "revoked", "reissued"] as const) {
      const { heading, words } = await read(language.code, status);
      expect(heading).toBe(verifyText(language.code).results[status].title);
      // The two LinkedIn buttons are for the recipient and stay in English.
      expect(words.replace("Add to LinkedIn profile", "").replace("Share on LinkedIn", "")).not.toMatch(/Record|found|compare|Status|Active|Recipient|Issue|Code|Verify|December|August|ended|revoked|Mobile|agree|Send|Hide|Report|From|free|\{|undefined/);
    }
    language.signedOff = false;
    expect((await read(language.code, "active")).heading).toBe("Record found — compare details");
  });

  it("asks the scanner to compare, and says no more than that a record was found", () => {
    const { title } = verifyText(language.code).results.active;
    expect(title.split(" — ")).toHaveLength(2);
    expect(title).not.toBe(verifyText("en").results.active.title);
  });
});
