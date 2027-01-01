import { describe, expect, it } from "vitest";
import { certificateMessage } from "../../supabase/functions/certificate-email/message";

const item = { id: "1", email: "p@example.com", reply_to: null, recipient_name: "Priya <b>", recipient_token: "abc", code: "QRT-1", org_name: "Tally & Co", org_logo_url: null, color: null };

describe("the recipient's email", () => {
  it("is addressed to that recipient, with their own link", () => {
    const message = certificateMessage(item, "certificates@example.com", "https://example.com");
    expect(message.to).toEqual(["p@example.com"]);
    expect(message.text).toContain("https://example.com/c/abc");
    expect(message.subject).toBe("Your certificate from Tally & Co");
    expect(message.html).not.toContain("<b>");
  });
  it("says so when the certificate was corrected", () => {
    const message = certificateMessage({ ...item, corrected: true }, "certificates@example.com", "https://example.com");
    expect(message.subject).toBe("Your corrected certificate from Tally & Co");
    expect(message.html).toContain("Tally &#38; Co has corrected your certificate.");
    expect(message.text).toContain("The code and QR code are the same.");
  });
  it("names Qertiva, unless the issuer's plan shows only their own name", () => {
    const free = certificateMessage({ ...item, show_qertiva: true }, "certificates@example.com", "https://example.com");
    expect(free.from).toBe('"Tally & Co via Qertiva" <certificates@example.com>');
    expect(free.text).toContain("Sent by Qertiva for Tally & Co.");
    const growth = certificateMessage({ ...item, show_qertiva: false }, "certificates@example.com", "https://example.com");
    expect(growth.from).toBe('"Tally & Co" <certificates@example.com>');
    expect(JSON.stringify(growth)).not.toMatch(/qertiva/i);
  });
});
