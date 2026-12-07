export const MAX_PRINT_PROFILE_BYTES = 16 * 1024 * 1024;

/** @param {ArrayBuffer | Uint8Array} input */
export function validatePrintProfile(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const invalid = () => new Error("Choose a valid CMYK output ICC profile supplied by your printer.");
  if (bytes.byteLength < 132 || bytes.byteLength > MAX_PRINT_PROFILE_BYTES) throw invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const signature = (offset) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (view.getUint32(0) !== bytes.byteLength || ![2, 4].includes(bytes[8]) || signature(12) !== "prtr"
    || signature(16) !== "CMYK" || !["Lab ", "XYZ "].includes(signature(20)) || signature(36) !== "acsp") {
    throw invalid();
  }
  const count = view.getUint32(128);
  const tableEnd = 132 + count * 12;
  if (count === 0 || tableEnd > bytes.byteLength) throw invalid();
  for (let row = 132; row < tableEnd; row += 12) {
    const offset = view.getUint32(row + 4);
    const size = view.getUint32(row + 8);
    if (offset < tableEnd || offset % 4 !== 0 || size < 8 || offset + size > bytes.byteLength) throw invalid();
  }
}

