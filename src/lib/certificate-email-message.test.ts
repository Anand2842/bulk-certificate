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
  it("says so when the name was corrected", () => {
    const message = certificateMessage({ ...item, corrected: true }, "certificates@example.com", "https://example.com");
    expect(message.subject).toBe("Your corrected certificate from Tally & Co");
    expect(message.html).toContain("Tally &#38; Co has corrected the name");
    expect(message.text).toContain("The code and QR code are the same.");
  });
});
