import { beforeEach, expect, it, vi } from "vitest";
import { saveAllRecords } from "./record-export";

const mocks = vi.hoisted(() => ({ page: vi.fn(), after: vi.fn(), org: vi.fn(), save: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const query = {
    select: () => query, eq: (...args: unknown[]) => { mocks.org(...args); return query; }, neq: () => query,
    gt: (...args: unknown[]) => { mocks.after(...args); return query; }, order: () => query, limit: mocks.page,
  };
  return { supabase: { from: () => query } };
});
vi.mock("./certificate-download", () => ({ saveCertificateFile: mocks.save }));

const record = (index: number, more = {}) => ({
  id: `id-${index}`, recipient_name: `Example ${index}`, recipient_email: null, recipient_phone: null, serial_number: `QRT-${index}`,
  status: "active", issued_at: new Date(Date.UTC(2026, 11, 1, 0, 0, index)).toISOString(), valid_until: null, verification_token: `token-${index}`,
  recipient_data: { course: "Design" }, certificate_batches: { name: "December" }, ...more,
});
const read = (blob: Blob) => new Promise<string>((resolve) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result as string);
  reader.readAsText(blob);
});
beforeEach(() => vi.clearAllMocks());

it("reads every page of the workspace, and keeps revoked and ended certificates in the list", async () => {
  mocks.page.mockResolvedValueOnce({ data: Array.from({ length: 500 }, (_, index) => record(index)), error: null }).mockResolvedValueOnce({
    data: [record(500, { status: "revoked" }), record(501, { valid_until: "2026-12-02T00:00:00Z", recipient_name: "=1+1", recipient_data: { grade: "A" } })], error: null,
  });
  expect(await saveAllRecords("org")).toBe(502);
  expect(mocks.org).toHaveBeenCalledWith("organization_id", "org");
  expect(mocks.after).toHaveBeenCalledExactlyOnceWith("id", "id-499");
  const lines = (await read(mocks.save.mock.calls[0][0])).split("\r\n");
  expect(lines).toHaveLength(503);
  expect(lines[0]).toContain("Name,Email,Phone,Batch,Certificate number,Status,Issued on,Valid until,Verification link,course,grade");
  expect(lines[501]).toContain("QRT-500,revoked");
  expect(lines[502]).toMatch(/^"'=1\+1",.*QRT-501,ended,.*,,A$/);
});

it("saves nothing when a page fails", async () => {
  mocks.page.mockResolvedValueOnce({ data: Array.from({ length: 500 }, (_, index) => record(index)), error: null })
    .mockResolvedValueOnce({ data: null, error: new Error("offline") });
  await expect(saveAllRecords("org")).rejects.toThrow("offline");
  expect(mocks.save).not.toHaveBeenCalled();
});
