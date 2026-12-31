import { Blob as NodeBlob } from "node:buffer";
import { readFileSync } from "node:fs";
import { PDFArray, PDFDict, PDFDocument, PDFName } from "pdf-lib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { extractPrintPage, preflightPrintArtwork, printGeometry, renderPrintPdf } from "./print-renderer";
import type { PrintDetails } from "./print-types";

const options: PrintDetails = {
  event_name: "Sample Conference", organizer: "Sample Organizer", vendor_name: "Sample Print Shop",
  title: "Participation", event_date: "2026-12-18", due_date: "2026-12-17", paper: "a4",
  stock: "Uncoated", quote: "", artwork_path: "sample.pdf", safe_mm: 8, name_y: 50, name_size: 34,
  name_color: "#172b2d", minimal: false, vendor_line: true,
};

afterEach(() => vi.unstubAllGlobals());

describe("Print Desk PDF", () => {
  it("takes JPEG artwork and measures its sharpness", async () => {
    vi.stubGlobal("Blob", NodeBlob);
    // The start of a 3508 x 2480 JPEG: the size is all this check reads.
    const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0x09, 0xb0, 0x0d, 0xb4, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1);
    expect(await preflightPrintArtwork(new Blob([jpeg]), "a4")).toEqual({ extension: "jpg", dpi: 299, bleed: false });
    await expect(preflightPrintArtwork(new Blob(["GIF89a"]), "a4")).rejects.toThrow("PDF, PNG or JPEG");
  });

  it("embeds the print font and preserves page boxes when extracting a reprint", async () => {
    vi.stubGlobal("Blob", NodeBlob);
    const fontBytes = readFileSync("public/fonts/noto-sans-print.ttf");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(fontBytes)));
    const g = printGeometry("a4");
    const input = await PDFDocument.create();
    const original = input.addPage([g.pageWidth, g.pageHeight]);
    original.setTrimBox(g.left, g.bottom, g.width, g.height);
    original.drawText("Sample artwork");
    const artwork = new Blob([Uint8Array.from(await input.save()).buffer], { type: "application/pdf" });
    expect((await preflightPrintArtwork(artwork, "a4")).bleed).toBe(true);

    const recipients = ["Alexandria Catherine Montgomery-Rodriguez de la Cruz", "Zoë Noël Łukasz"].map((recipient_name, index) => ({
      attendee_id: "000" + index, recipient_name, serial_number: "PRINT-EXAMPLE-" + index,
      verification_token: "print-sample-" + index,
    }));
    const press = await renderPrintPdf(options, artwork, recipients, "https://print-pilot.example.test");
    const parsed = await PDFDocument.load(new Uint8Array(await press.arrayBuffer()));
    expect(parsed.getPageCount()).toBe(2);
    const page = parsed.getPage(1);
    const fonts = page.node.Resources()!.lookup(PDFName.of("Font"), PDFDict);
    const font = fonts.lookup(fonts.keys()[0], PDFDict);
    const descendant = font.lookup(PDFName.of("DescendantFonts"), PDFArray).lookup(0, PDFDict);
    const descriptor = descendant.lookup(PDFName.of("FontDescriptor"), PDFDict);
    expect(descriptor.has(PDFName.of("FontFile2"))).toBe(true);
    expect(page.getTrimBox().width).toBeCloseTo(g.width);
    expect(page.getBleedBox().width).toBeCloseTo(g.width + g.bleed * 2);

    const reprint = await extractPrintPage(press, 1);
    const one = await PDFDocument.load(new Uint8Array(await reprint.arrayBuffer()));
    expect(one.getPageCount()).toBe(1);
    expect(one.getPage(0).getTrimBox()).toEqual(page.getTrimBox());
  });
});

