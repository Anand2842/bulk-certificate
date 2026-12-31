const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value;
});

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index++) crc = crcTable[(crc ^ bytes[index]) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** A ZIP of this kind cannot pass 4 GB. This leaves room for one more large file. */
export const MAX_ZIP_BYTES = 3.8 * 1024 ** 3;

/** Little-endian fields, each given as [bytes, value]. */
function fields(...values: [2 | 4, number][]) {
  const view = new DataView(new ArrayBuffer(values.reduce((size, [width]) => size + width, 0)));
  let at = 0;
  for (const [width, value] of values) {
    if (width === 2) view.setUint16(at, value, true); else view.setUint32(at, value, true);
    at += width;
  }
  return new Uint8Array(view.buffer);
}

/**
 * A ZIP that keeps finished files as Blobs, which the browser can move out of memory, so hundreds of large PDFs fit in one ZIP.
 * Files are stored as they are: PDFs and pictures are compressed already. Stay under 4 GB and 65,535 files.
 */
export function createZip() {
  const parts: BlobPart[] = [];
  const directory: Uint8Array[] = [];
  const names = new Set<string>();
  const now = new Date();
  const time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1;
  const date = (now.getFullYear() - 1980) << 9 | (now.getMonth() + 1) << 5 | now.getDate();
  let offset = 0;
  return {
    async add(name: string, file: Blob) {
      if (names.has(name)) throw new Error(`Two files are called ${name}.`);
      names.add(name);
      const path = new TextEncoder().encode(name);
      const crc = crc32(new Uint8Array(await file.arrayBuffer()));
      // Version 2.0, UTF-8 names, stored.
      const shared: [2 | 4, number][] = [[2, 20], [2, 0x0800], [2, 0], [2, time], [2, date], [4, crc], [4, file.size], [4, file.size], [2, path.length], [2, 0]];
      const header = fields([4, 0x04034b50], ...shared);
      parts.push(header, path, file);
      directory.push(fields([4, 0x02014b50], [2, 20], ...shared, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]), path);
      offset += header.length + path.length + file.size;
    },
    finish() {
      const size = directory.reduce((total, { length }) => total + length, 0);
      const end = fields([4, 0x06054b50], [2, 0], [2, 0], [2, names.size], [2, names.size], [4, size], [4, offset], [2, 0]);
      return new Blob([...parts, ...directory, end], { type: "application/zip" });
    },
  };
}
