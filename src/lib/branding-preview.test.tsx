import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream } from "pdf-lib";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BrandingPreview from "@/components/BrandingPreview";
import Verify from "@/pages/Verify";
import { certificateMessage } from "../../supabase/functions/certificate-email/message";
import { builtInIssuanceTemplate, certificateDesigns } from "./certificate-designs";
import { prepareCertificateRenderer } from "./certificate-generator";
import { certificateGenerationConfig } from "./certificate-issuance";
import { hasGrowthPlan } from "./usage";

const { rpc, png } = vi.hoisted(() => ({ rpc: vi.fn(), png: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("./certificate-html-renderer", async (actual) => ({ ...await actual<object>(), buildQrDataUrl: async () => `data:image/png;base64,${png}` }));

const issuer = "Sunrise Institute";
const plans = [["free", "Free"], ["starter", "Starter"], ["growth", "Growth"], ["institute", "Institute"]] as const;
let show = true; // What the database sends for the plan.
let offers = true;
let offer: unknown = null;

beforeEach(() => {
  offers = true;
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, blob: async () => ({ arrayBuffer: async () => Uint8Array.from(atob(png), (c) => c.charCodeAt(0)).buffer }) })));
  rpc.mockReset().mockImplementation((name: string) => {
    const reply = Promise.resolve({ error: null, data: name === "get_features" ? { scan_offers: offers } : name === "get_scan_offer" ? offer : name === "get_certificate_verification_page" ? [{
      id: "sample", organization_id: "sample", serial_number: "QRT-2026-SAMPLE", recipient_name: "Priya Sharma", recipient_data: {}, status: "active", issued_at: "2026-12-12T00:00:00+05:30",
      valid_until: null, language: "en", org_name: issuer, org_logo_url: null, verification_fields: [], show_qertiva: show,
    }] : null });
    return Object.assign(reply, { abortSignal: () => reply });
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const open = (page: JSX.Element, path = "/") => render(<HelmetProvider><QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[path]}>{page}</MemoryRouter></QueryClientProvider></HelmetProvider>);
const preview = async (plan: string) => {
  open(<BrandingPreview />);
  fireEvent.click(screen.getByRole("button", { name: plan }));
  await waitFor(() => expect(screen.getByText("Certificate PDF").closest("section")).toHaveTextContent("Certificate ID"));
};
const panel = (title: string) => screen.getByText(title).closest("section")!;
/** The picture itself, without the words above it. */
const picture = (title: string) => panel(title).lastElementChild as HTMLElement;

/** The same certificate through the code that makes the PDF: the words on it, and the artwork behind them. */
async function realPdf(showQertiva: boolean) {
  const [design] = certificateDesigns;
  const make = await prepareCertificateRenderer({ ...certificateGenerationConfig(builtInIssuanceTemplate(design), design.fields, issuer, null, new Date()), showQertiva }, "https://example.com");
  const pdf = await PDFDocument.load(await make({ recipientName: "Priya Sharma", recipientData: design.sampleData, serialNumber: "QRT-2026-SAMPLE", verificationToken: "x" }));
  const contents = pdf.getPage(0).node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => pdf.context.lookup(ref)) : [contents];
  const drawn = streams.map((stream) => new TextDecoder("latin1").decode(decodePDFRawStream(stream as PDFRawStream).decode())).join("\n");
  return {
    words: [...drawn.matchAll(/<([0-9A-F]+)> Tj/g)].map(([, hex]) => hex.replace(/../g, (pair) => String.fromCharCode(Number.parseInt(pair, 16)))),
    artwork: String(vi.mocked(fetch).mock.calls.at(-1)![0]),
  };
}

describe.each(plans)("the branding preview for %s", (plan, name) => {
  const branded = !hasGrowthPlan({ plan });
  beforeEach(() => { show = branded; });

  it("has the small print and artwork of the real PDF", async () => {
    await preview(name);
    const { words, artwork } = await realPdf(branded);
    expect(words).toContain(branded ? "Scan to verify · Qertiva" : "Scan to verify");
    expect(words.join().includes("Qertiva")).toBe(branded);
    const drawn = picture("Certificate PDF");
    for (const line of words) expect(drawn).toHaveTextContent(line);
    expect(drawn.textContent!.includes("Qertiva")).toBe(branded);
    expect(drawn.innerHTML).toContain(artwork);
    expect(artwork.endsWith("-plain.png")).toBe(!branded);
  });

  it("has the header, result and footer of the real verification page", async () => {
    await preview(name);
    const [header, body] = picture("Verification page").children;
    const shown = { header: header.textContent, lines: [...body.children].map((line) => line.textContent), text: body.textContent };
    cleanup();
    offer = null;
    open(<Routes><Route path="/verify/:id" element={<Verify />} /></Routes>, "/verify/sample-qr");
    const card = (await screen.findByText("Record found — compare details")).closest("[aria-live] > div");
    expect(shown.lines[0]).toBe(card!.textContent);
    expect(shown.header).toBe(screen.getByRole("banner").firstElementChild!.firstElementChild!.textContent);
    expect(shown.lines[1]).toBe(screen.queryByText(/^Verification by/)?.textContent);
    expect(/qertiva/i.test(document.body.textContent!)).toBe(branded);
    expect(/qertiva/i.test(shown.header + shown.text!)).toBe(branded);
  });

  it("has the real email", async () => {
    await preview(name);
    const email = certificateMessage({ id: "sample", email: "priya@example.com", reply_to: null, recipient_name: "Priya Sharma", recipient_token: "sample", code: "QRT-2026-SAMPLE",
      org_name: issuer, org_logo_url: null, color: null, show_qertiva: show }, "certificates@example.com", "https://example.com");
    expect(screen.getByTitle("Sample email")).toHaveAttribute("srcdoc", email.html);
    expect(email.html.includes("Qertiva")).toBe(branded);
    expect(picture("Email to the recipient")).toHaveTextContent(branded ? "Sunrise Institute via Qertiva" : /^Sunrise InstituteYour certificate/);
  });

  it("shows under the result only what the plan gets there", async () => {
    await preview(name);
    await waitFor(() => expect(document.body).not.toHaveTextContent(/Under the result[^.]*\(coming soon\)/));
    const own = screen.queryByText("Under the result, with the offers add-on");
    expect(Boolean(own)).toBe(!branded);
    if (own) expect(picture("Under the result, with the offers add-on")).not.toHaveTextContent(/qertiva/i);
    const line = picture(branded ? "Under the result" : "Under the result, without the add-on").textContent;
    expect(/qertiva/i.test(line!)).toBe(branded);
    cleanup();
    offer = { type: "introduction", branded };
    open(<Routes><Route path="/verify/:id" element={<Verify />} /></Routes>, "/verify/sample-qr");
    expect((await screen.findByText(/^Issue certificates like this/)).closest(branded ? "section" : "p")).toHaveTextContent(line!);
  });
});

it("says what is not switched on yet", async () => {
  offers = false;
  await preview("Growth");
  expect(within(panel("Under the result, with the offers add-on")).getByText("(coming soon)")).toBeInTheDocument();
  expect(within(panel("Under the result, without the add-on")).getByText("(coming soon)")).toBeInTheDocument();
});
