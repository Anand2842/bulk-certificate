import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shareCaptions } from "@/lib/share-captions";
import { languages } from "@/lib/verify-languages";
import { RecipientShare } from "./RecipientShare";

const rpc = vi.hoisted(() => vi.fn(() => Promise.resolve({ data: null, error: null })));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

const hindi = languages.find(({ code }) => code === "hi")!;
const certificate = { title: "Tally Prime", issuer: "Sunrise", link: "https://site.example/verify/t", issuedAt: "2026-12-12", validUntil: null, credentialId: "QRT-1" } as never;
const show = (props: { language?: string; ownCaption?: string | null } = {}) => render(<RecipientShare token="t" certificate={certificate} showQertiva {...props} />);
const words = () => (screen.getByLabelText("Your words") as HTMLTextAreaElement).value;

beforeEach(() => {
  hindi.signedOff = false;
  rpc.mockClear();
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } });
});
afterEach(() => { cleanup(); hindi.signedOff = true; });

describe("a recipient's words", () => {
  it("are English, with nothing to choose, until the certificate's language is signed off", () => {
    show({ language: "hi" });
    expect(words()).toBe("I received Tally Prime from Sunrise.");
    expect(screen.queryByRole("group", { name: "Start from" })).toBeNull();
  });

  it("start in the certificate's language once it is, with English one press away", () => {
    hindi.signedOff = true;
    show({ language: "hi" });
    expect(words()).toBe("मुझे Sunrise से यह प्रमाणपत्र मिला: Tally Prime।");
    fireEvent.click(screen.getByRole("button", { name: "English" }));
    expect(words()).toBe("I received Tally Prime from Sunrise.");
  });

  it("start from the institute's own words when the database sends them, and can still be changed", () => {
    show({ ownCaption: "I finished {certificate} at {issuer}!" });
    expect(words()).toBe("I finished Tally Prime at Sunrise!");
    fireEvent.change(screen.getByLabelText("Your words"), { target: { value: "My own" } });
    expect(screen.getByRole("link", { name: "X" })).toHaveAttribute("href", expect.stringContaining("text=My%20own"));
    expect(shareCaptions({ title: "$&", issuer: "B", own: "  " }).map(({ text }) => text)).toEqual(["I received $& from B."]);
  });

  it("records every platform under its own name", () => {
    show();
    for (const [name, platform] of [["LinkedIn", "linkedin_post"], ["WhatsApp", "whatsapp"], ["Facebook", "facebook"], ["X", "x"], ["Telegram", "telegram"]]) {
      fireEvent.click(screen.getByRole("link", { name }));
      expect(rpc).toHaveBeenLastCalledWith("log_recipient_share", { _token: "t", _platform: platform });
    }
    expect(rpc).toHaveBeenCalledTimes(5);
  });
});
