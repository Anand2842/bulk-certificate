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

// jsdom's Blob has no arrayBuffer of its own.
Blob.prototype.arrayBuffer ??= function (this: Blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(this);
  });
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

  it("keeps certificates with large artwork in one ZIP, and splits only the PDF for a printer", async () => {
    const rows = ["A", "B", "C"].map((serial_number) => ({ ...record, serial_number }));
    const { PDFDocument } = await import("pdf-lib");
    const page = await PDFDocument.create();
    page.addPage([842, 595]);
    const draw = async () => Object.defineProperty(new Blob([await page.save()]), "size", { value: 150 * 1024 * 1024 });
    await saveCertificatesZip(rows, "Batch", vi.fn(), 1, { draw });
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.save.mock.calls[0][1]).toBe("Batch_1-3.zip");

    await saveCertificatesZip(rows, "Batch", vi.fn(), 1, { format: "print", draw });
    expect(mocks.save).toHaveBeenCalledTimes(2);
    const pack = await JSZip.loadAsync(mocks.save.mock.calls[1][0]);
    expect(Object.keys(pack.files)).toEqual(["print.pdf", "print-2.pdf", "list.csv"]);
    expect(await pack.file("list.csv")!.async("string")).toContain('"print-2.pdf, page 1"');
  });

  it("saves nothing and explains why when every certificate fails", async () => {
    mocks.render.mockRejectedValue(new Error("no artwork"));
    await expect(saveCertificatesZip([record, record], "Batch", vi.fn())).rejects.toThrow("no artwork");
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("sorts files into folders whose names are safe, and joins certificates into one PDF for a printer", async () => {
    const rows = [{ ...record, recipient_data: { Branch: "../Pune: East" } }, { ...record, serial_number: "QRT-2026-B", recipient_data: {} }];
    await saveCertificatesZip(rows, "Batch", vi.fn(), 1, { folder: "Branch" });
    const folders = await JSZip.loadAsync(mocks.save.mock.calls[0][0]);
    expect(Object.values(folders.files).filter(({ dir }) => !dir).map(({ name }) => name).sort()).toEqual(["Other/Example_One_QRT-2026-B.pdf", "Pune East/Example_One_QRT-2026-A.pdf", "list.csv"]);

    const { PDFDocument } = await import("pdf-lib");
    const page = await PDFDocument.create();
    page.addPage([842, 595]);
    mocks.render.mockResolvedValue(await page.save());
    const draw = async () => ({ size: 1, arrayBuffer: async () => page.save() }) as unknown as Blob; // jsdom's Blob cannot be read back
    await saveCertificatesZip(rows, "Batch", vi.fn(), 1, { format: "print", draw });
    const pack = await JSZip.loadAsync(mocks.save.mock.calls[1][0]);
    const print = await PDFDocument.load(await pack.file("print.pdf")!.async("uint8array"));
    expect(print.getPages().map((sheet) => sheet.getSize())).toEqual([{ width: 842, height: 595 }, { width: 842, height: 595 }]);
    expect(await pack.file("list.csv")!.async("string")).toContain('"print.pdf, page 2"');
  });
});
