// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { STORAGE_CHUNK_SIZE, uploadPrintPdf } from "../../scripts/print-worker-upload.mjs";

const base = {
  storageOrigin: "https://storage.example.test",
  credential: "fixture-worker-token",
  bucket: "print-desk",
  path: "workspace/order/press/job/file.pdf",
  signal: new AbortController().signal,
};
const uploadRoute = "/storage/v1/upload/resumable/fixture";

afterEach(() => vi.unstubAllGlobals());

describe("background press PDF upload", () => {
  it("continues from the stored offset when a chunk response is lost", async () => {
    const bytes = Buffer.alloc(STORAGE_CHUNK_SIZE + 17);
    const offsets: number[] = [];
    let received = 0;
    let checks = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: URL, init: RequestInit) => {
      expect(url.origin).toBe(base.storageOrigin);
      const headers = new Headers(init.headers);
      expect(headers.get("authorization")).toBe("Bearer " + base.credential);
      if (init.method === "POST") {
        expect(headers.get("upload-length")).toBe(String(bytes.length));
        expect(headers.get("upload-metadata")).toContain("bucketName " + Buffer.from(base.bucket).toString("base64"));
        return new Response(null, { status: 201, headers: { location: uploadRoute } });
      }
      expect(url.pathname).toBe(uploadRoute);
      if (init.method === "HEAD") {
        checks++;
        return new Response(null, { status: 200, headers: { "upload-offset": String(received) } });
      }
      expect(init.method).toBe("PATCH");
      offsets.push(Number(headers.get("upload-offset")));
      received += (init.body as Uint8Array).byteLength;
      if (offsets.length === 1) throw new Error("Chunk acknowledgment lost");
      return new Response(null, { status: 204, headers: { "upload-offset": String(received) } });
    }));
    await uploadPrintPdf({ ...base, bytes });
    expect(checks).toBe(1);
    expect(offsets).toEqual([0, STORAGE_CHUNK_SIZE]);
    expect(received).toBe(bytes.length);
  });

  it("keeps worker credentials on the configured Storage origin", async () => {
    const request = vi.fn().mockResolvedValue(new Response(null, {
      status: 201, headers: { location: "https://foreign.example.test" + uploadRoute },
    }));
    vi.stubGlobal("fetch", request);
    await expect(uploadPrintPdf({ ...base, bytes: Buffer.of(1) })).rejects.toThrow("invalid upload URL");
    expect(request).toHaveBeenCalledTimes(1);
  });
});

