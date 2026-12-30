import JSZip from "jszip";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { certificatePdfSource, saveCertificatesZip, type CertificateRecord } from "./certificate-pdf-source";

const mocks = vi.hoisted(() => ({ design: vi.fn(), download: vi.fn(), prepare: vi.fn(), render: vi.fn(), save: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const query = { select: () => query, eq: () => query, maybeSingle: mocks.design };
  return { supabase: { from: () => query, storage: { from: () => ({ download: mocks.download }) } } };
});
vi.mock("./certificate-download", async (original) => ({
  ...await original<typeof import("./certificate-download")>(), saveCertificateFile: mocks.save,
}));
vi.mock("./certificate-generator", () => ({ prepareCertificateRenderer: mocks.prepare }));

const record: CertificateRecord = {
  batch_id: "batch", template_id: "template", serial_number: "QRT-2026-A", recipient_name: "Example One",
  recipient_data: { course: "Design" }, verification_token: "token", pdf_url: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.design.mockResolvedValue({ data: { render_config: { width: 842 } }, error: null });
  mocks.prepare.mockResolvedValue(mocks.render);
  mocks.render.mockResolvedValue(new Uint8Array([1]));
});

describe("certificate PDFs", () => {
  it("draws from the saved record and loads each batch design once", async () => {
    const draw = certificatePdfSource();
    await draw(record);
    await draw({ ...record, recipient_name: "Example Two" });
    expect(mocks.design).toHaveBeenCalledTimes(1);
    expect(mocks.prepare).toHaveBeenCalledTimes(1);
    expect(mocks.render).toHaveBeenLastCalledWith({
      recipientName: "Example Two", recipientData: { course: "Design" }, serialNumber: "QRT-2026-A", verificationToken: "token",
    });
    expect(mocks.download).not.toHaveBeenCalled();
  });

  it("downloads the stored PDF of an older certificate", async () => {
    const stored = new Blob(["pdf"]);
    mocks.download.mockResolvedValue({ data: stored, error: null });
    await expect(certificatePdfSource()({ ...record, pdf_url: "storage:org/batch/file.pdf" })).resolves.toBe(stored);
    expect(mocks.download).toHaveBeenCalledWith("org/batch/file.pdf");
    expect(mocks.render).not.toHaveBeenCalled();
  });

  it("refuses a certificate whose design was never saved", async () => {
    mocks.design.mockResolvedValue({ data: null, error: null });
    await expect(certificatePdfSource()(record)).rejects.toThrow("no saved design");
  });

  it("finishes the ZIP without a certificate that fails, and returns it for a retry", async () => {
    const rows = ["One", "Two", "Three"].map((recipient_name) => ({ ...record, recipient_name, serial_number: recipient_name }));
    mocks.render.mockImplementation(async ({ recipientName }) => {
      if (recipientName === "Three") throw new Error("bad name");
      return new Uint8Array([1]);
    });
    await expect(saveCertificatesZip(rows, "Batch", vi.fn())).resolves.toEqual({ total: 3, failed: [rows[2]] });
    expect(mocks.save).toHaveBeenCalledTimes(1);
    const zip = await JSZip.loadAsync(mocks.save.mock.calls[0][0]);
    const list = await zip.file("list.csv")!.async("string");
    expect(list.trim().split("\r\n")).toHaveLength(3);
    expect(list).toMatch(/One,One,https?:\/\/[^,]+\/verify\/token,[^,]+\.pdf/);
  });

  it("saves nothing and explains why when every certificate fails", async () => {
    mocks.render.mockRejectedValue(new Error("no artwork"));
    await expect(saveCertificatesZip([record, record], "Batch", vi.fn())).rejects.toThrow("no artwork");
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
