import { beforeEach, describe, expect, it, vi } from "vitest";
import { certificatePdfSource, type CertificateRecord } from "./certificate-pdf-source";

const mocks = vi.hoisted(() => ({ design: vi.fn(), download: vi.fn(), prepare: vi.fn(), render: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const query = { select: () => query, eq: () => query, maybeSingle: mocks.design };
  return { supabase: { from: () => query, storage: { from: () => ({ download: mocks.download }) } } };
});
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
});
