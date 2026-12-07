import { setTimeout as pause } from "node:timers/promises";

export const STORAGE_CHUNK_SIZE = 6 * 1024 * 1024;

function offset(response, length) {
  const value = response.headers.get("upload-offset");
  const parsed = value === null || !/^\d+$/.test(value) ? NaN : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > length) throw new Error("Invalid storage upload offset.");
  return parsed;
}

export async function uploadPrintPdf({ storageOrigin, credential, bucket, path, bytes, signal }) {
  const endpoint = new URL("/storage/v1/upload/resumable", storageOrigin);
  const headers = { authorization: "Bearer " + credential, apikey: credential, "Tus-Resumable": "1.0.0" };
  const request = (url, options) => fetch(url, {
    ...options,
    headers: { ...headers, ...options.headers },
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
  });
  const metadata = Object.entries({
    bucketName: bucket, objectName: path, contentType: "application/pdf", cacheControl: "0",
  }).map(([key, value]) => key + " " + Buffer.from(value).toString("base64")).join(",");
  const started = await request(endpoint, {
    method: "POST",
    headers: { "Upload-Length": String(bytes.length), "Upload-Metadata": metadata, "x-upsert": "false" },
  });
  const location = started.headers.get("location");
  if (!started.ok || !location) throw new Error("Could not start storage upload.");
  const address = new URL(location, endpoint);
  if (address.origin !== endpoint.origin || !address.pathname.startsWith(endpoint.pathname + "/")) {
    throw new Error("Storage returned an invalid upload URL.");
  }

  let position = 0;
  let failures = 0;
  while (position < bytes.length) {
    signal.throwIfAborted();
    const end = Math.min(position + STORAGE_CHUNK_SIZE, bytes.length);
    try {
      const sent = await request(address, {
        method: "PATCH", body: bytes.subarray(position, end),
        headers: { "Upload-Offset": String(position), "Content-Type": "application/offset+octet-stream" },
      });
      if (!sent.ok || offset(sent, bytes.length) !== end) throw new Error("Storage did not accept the PDF chunk.");
      position = end;
      failures = 0;
    } catch (error) {
      signal.throwIfAborted();
      if (++failures >= 3) throw error;
      await pause(failures * 1_000, undefined, { signal });
      // Ask Storage what it has before retrying. The write may have succeeded
      // even when the response did not reach this worker.
      try {
        const confirmed = await request(address, { method: "HEAD" });
        if (!confirmed.ok) continue;
        const next = offset(confirmed, bytes.length);
        if (next >= position && next <= end) {
          if (next > position) failures = 0;
          position = next;
        }
      } catch {
        signal.throwIfAborted();
      }
    }
  }
}

