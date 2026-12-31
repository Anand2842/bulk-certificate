import { getDocument, GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs";
import worker from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = worker;

/** 200 dots an inch on A4: sharp in print, without making every certificate a large file. */
const longSide = 2339;

/** Draws pages of a PDF on this device: the first one, or all of them. */
export async function drawPdf(data: ArrayBuffer | Uint8Array, { all = false, single = false, side = longSide } = {}) {
  const task = getDocument({ data });
  try {
    const pdf = await task.promise;
    if (single && pdf.numPages > 1) throw new Error("The PDF has more than one page.");
    const pages: HTMLCanvasElement[] = [];
    for (let number = 1; number <= (all ? pdf.numPages : 1); number++) {
      const page = await pdf.getPage(number);
      const { width, height } = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: side / Math.max(width, height) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport }).promise;
      pages.push(canvas);
    }
    return pages;
  } finally {
    void task.destroy();
  }
}

/** Turns a one-page PDF into a picture on this device. */
export async function pdfPicture(file: File) {
  const [canvas] = await drawPdf(await file.arrayBuffer(), { single: true });
  const picture = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.95));
  if (!picture) throw new Error("Could not draw this PDF.");
  return new File([picture], "template.jpg", { type: "image/jpeg" });
}
