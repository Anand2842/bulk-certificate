import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";
import RecipientCertificate from "@/pages/RecipientCertificate";
import { issuerMessage } from "../../supabase/functions/_shared/issuer-message";
import { certificateMessage } from "../../supabase/functions/certificate-email/message";
import { verifyText } from "./verify-languages";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

/** Validity can end. Verification does not, and nothing we write may suggest that it does. */
const verificationEnds = /\b(verification|QR code|code|record) (will |has |have )?(ends?|ended|expires?|expired|stops?|stopped)\b|no longer (be )?verif|renew[^.]*\bverification\b|extension fee|genuine/i;

it("keeps validity and verification apart in every end date message", () => {
  const recipient = certificateMessage({ id: "1", email: "p@example.com", reply_to: null, recipient_name: "Priya", recipient_token: "t", code: "QRT-1", org_name: "Asha Institute", org_logo_url: null, color: null, show_qertiva: true,
    kind: "ending", valid_until: "2027-03-05T18:29:59Z" } as Parameters<typeof certificateMessage>[0], "c@example.com", "https://site.example");
  const issuer = issuerMessage({ id: "1", email: "o@example.com", org_name: "Asha Institute", kind: "ending", data: { count: 4, days: 30 } }, "c@example.com", "https://site.example");
  const { results, offer } = verifyText("en");
  for (const text of [recipient.subject, recipient.text, issuer.subject, issuer.text, results.ended.text, offer.renewLine]) expect(text).not.toMatch(verificationEnds);
  expect(recipient.text).toContain("Its record can still be verified after that date.");
  expect(issuer.text).toContain("You can extend them free. The QR code and certificate code stay the same.");
  expect(issuer.text).toContain("Their records can still be verified after the end date.");
  expect(offer.renewLine).toContain("It stays verifiable either way.");
  // The rule itself works.
  for (const wrong of ["Your verification expires in 7 days.", "The QR code stops working on 5 March.", "Renew to keep your verification.", "It can no longer be verified."]) expect(wrong).toMatch(verificationEnds);
});

it.each([["ended", true], ["active", false], ["revoked", false]])("the recipient's page says how to renew only when it is %s", async (status, renewal) => {
  rpc.mockResolvedValue({ error: null, data: { status, recipient_name: "Priya Sharma", recipient_data: {}, serial_number: "QRT-1", verification_token: "v", issued_at: "2026-03-05T00:00:00Z", valid_until: "2026-12-05T18:29:59Z",
    org_name: "Asha Institute", org_logo_url: null, show_qertiva: true, title: "Safety course", config: null } });
  const { container } = render(<QueryClientProvider client={new QueryClient()}><HelmetProvider><MemoryRouter initialEntries={["/c/33333333-3333-4333-8333-333333333331"]}><Routes><Route path="/c/:token" element={<RecipientCertificate />} /></Routes></MemoryRouter></HelmetProvider></QueryClientProvider>);
  await screen.findByRole("heading", { level: 1, name: "Priya Sharma" });
  expect(Boolean(screen.queryByText(/Ask Asha Institute to renew this certificate/))).toBe(renewal);
  expect(container).toHaveTextContent("Open the verification page"); expect(container.textContent).not.toMatch(verificationEnds);
});
