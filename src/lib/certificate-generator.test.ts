import { PDFDict, PDFDocument, PDFName, PDFStream } from "pdf-lib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { prepareCertificateRenderer, type GenerationConfig } from "./certificate-generator";

const artwork = "https://assets.example.test/template.png";
const png = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII="),
  (byte) => byte.charCodeAt(0),
);
const config: GenerationConfig = {
  templateName: "Certificate test",
  organizationName: "Test workspace",
  width: 842,
  height: 595,
  fields: [{
    fieldKey: "recipient_name",
    label: "Recipient",
    xPosition: 50,
    yPosition: 50,
    fontSize: 24,
    fontColor: "#141e32",
    fontWeight: "bold",
    textAlign: "center",
  }],
  displayToggles: { showQrCode: false },
  assets: { backgroundUrl: artwork, sealUrl: artwork },
};

afterEach(() => vi.unstubAllGlobals());

describe("batch certificate artwork", () => {
  it("checks required artwork before preparing any certificates", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
    await expect(prepareCertificateRenderer(config, "https://certificates.example.test"))
      .rejects.toThrow("Could not load the template background.");
  });

  it("fetches shared artwork once and keeps it on every recipient's PDF", async () => {
    // jsdom's Blob has no arrayBuffer(), unlike browsers.
    const fetchImage = vi.fn().mockResolvedValue({ ok: true, blob: async () => ({ arrayBuffer: async () => png.buffer }) });
    vi.stubGlobal("fetch", fetchImage);
    const render = await prepareCertificateRenderer(config, "https://certificates.example.test");

    for (const recipientName of ["Example One", "Example Two"]) {
      const bytes = await render({
        recipientName,
        recipientData: {},
        serialNumber: "CERT-EXAMPLE",
        verificationToken: "fixture",
      });
      const pdf = await PDFDocument.load(bytes);
      const images = pdf.getPage(0).node.Resources()?.lookup(PDFName.of("XObject"), PDFDict);
      expect(images?.keys()).toHaveLength(2);
      expect(new Set(images?.values().map(String)).size).toBe(1);
      for (const key of images?.keys() ?? []) {
        const stream = images?.lookup(key, PDFStream);
        expect(stream?.dict.get(PDFName.of("Subtype"))?.toString()).toBe("/Image");
      }
    }
    expect(fetchImage).toHaveBeenCalledTimes(1);
  });
});
