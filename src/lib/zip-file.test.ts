import { Blob as NodeBlob } from "node:buffer";
import JSZip from "jszip";
import { afterEach, expect, it, vi } from "vitest";
import { createZip } from "./zip-file";

afterEach(() => vi.unstubAllGlobals());

it("makes a ZIP other programs can open, with names in any script and intact files", async () => {
  vi.stubGlobal("Blob", NodeBlob);
  const zip = createZip();
  const picture = Uint8Array.from({ length: 70_000 }, (_, index) => index * 7);
  await zip.add("Pune East/आशा_राव.pdf", new Blob([picture]));
  await zip.add("list.csv", new Blob(["Name\r\nआशा"]));
  await expect(zip.add("list.csv", new Blob([]))).rejects.toThrow("list.csv");
  const opened = await JSZip.loadAsync(Buffer.from(await zip.finish().arrayBuffer()), { checkCRC32: true });
  expect(Object.values(opened.files).filter(({ dir }) => !dir).map(({ name }) => name)).toEqual(["Pune East/आशा_राव.pdf", "list.csv"]);
  expect(await opened.file("Pune East/आशा_राव.pdf")!.async("uint8array")).toEqual(picture);
  expect(await opened.file("list.csv")!.async("string")).toBe("Name\r\nआशा");
});
