import { execFile } from "node:child_process";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import {
  decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream,
} from "pdf-lib";
import { validatePrintProfile } from "../src/lib/print-icc.mjs";

const run = promisify(execFile);
const name = (value) => PDFName.of(value);
const definition = [
  "%!",
  "[ /GTS_PDFXVersion (PDF/X-4) /Trapped /False /DOCINFO pdfmark",
  "[ /_objdef {PrintProfile} /type /stream /OBJ pdfmark",
  "[ {PrintProfile} << /N 4 >> /PUT pdfmark",
  "[ {PrintProfile} (profile.icc) (r) file /PUT pdfmark",
  "[ /_objdef {PrintIntent} /type /dict /OBJ pdfmark",
  "[ {PrintIntent} << /Type /OutputIntent /S /GTS_PDFX",
  "  /OutputConditionIdentifier (Custom) /Info (Printer-supplied CMYK output profile)",
  "  /DestOutputProfile {PrintProfile} >> /PUT pdfmark",
  "[ {Catalog} << /OutputIntents [ {PrintIntent} ] >> /PUT pdfmark",
].join("\n");

function failure(code, message) {
  return Object.assign(new Error(message), { code });
}

function check(condition, message) {
  if (!condition) throw failure("PRESS_PREFLIGHT", message);
}

function checkBox(actual, expected, label) {
  for (const key of ["x", "y", "width", "height"]) {
    check(Math.abs(actual[key] - expected[key]) < 0.05, label + " changed in conversion.");
  }
}

function checkColorSpace(object, context) {
  const color = context.lookup(object);
  if (color instanceof PDFDict) {
    for (const key of color.keys()) checkColorSpace(color.get(key), context);
  } else if (color instanceof PDFName) {
    check(!["/DeviceRGB", "/CalRGB", "/Lab"].includes(color.toString()), "The export still uses non-CMYK process color.");
  } else if (color instanceof PDFArray) {
    const family = color.lookup(0)?.toString();
    check(!["/CalRGB", "/Lab", "/Separation", "/DeviceN"].includes(family), "The export still uses non-CMYK process color.");
    if (family === "/ICCBased") {
      const profile = color.lookup(1, PDFRawStream);
      check(["1", "4"].includes(profile.dict.get(name("N"))?.toString()), "The export contains a non-CMYK process profile.");
    }
    if (family === "/Indexed" || family === "/Pattern" && color.size() > 1) checkColorSpace(color.get(1), context);
  }
}

export async function checkPressPdf(sourceBytes, outputBytes, profile, pagesTotal) {
  const [source, pdf] = await Promise.all([
    PDFDocument.load(sourceBytes, { updateMetadata: false }),
    PDFDocument.load(outputBytes, { updateMetadata: false }),
  ]);
  check(Buffer.from(outputBytes.subarray(0, 12)).toString().startsWith("%PDF-1.6"), "Unexpected PDF version for PDF/X-4.");
  const original = source.getPages();
  const pages = pdf.getPages();
  check(pages.length === original.length && pages.length === pagesTotal, "The press export page count does not match the release.");
  for (const [index, page] of pages.entries()) {
    check(page.getRotation().angle === original[index].getRotation().angle, "Page rotation changed in conversion.");
    checkBox(page.getMediaBox(), original[index].getMediaBox(), "Media box");
    checkBox(page.getTrimBox(), original[index].getTrimBox(), "Trim box");
    checkBox(page.getBleedBox(), original[index].getBleedBox(), "Bleed box");
  }
  const intents = pdf.catalog.lookupMaybe(name("OutputIntents"), PDFArray);
  check(intents?.size() === 1, "A single embedded print output intent is required.");
  const intent = intents.lookup(0, PDFDict);
  check(intent.get(name("S"))?.toString() === "/GTS_PDFX", "The output intent is missing the PDF/X marker.");
  const embedded = intent.lookupMaybe(name("DestOutputProfile"), PDFRawStream);
  check(embedded?.dict.get(name("N"))?.toString() === "4", "The output intent requires four CMYK components.");
  check(Buffer.from(decodePDFRawStream(embedded).decode()).equals(Buffer.from(profile)), "The PDF embeds a different ICC profile.");

  const metadata = pdf.catalog.lookupMaybe(name("Metadata"), PDFRawStream);
  const xmp = metadata && Buffer.from(decodePDFRawStream(metadata).decode()).toString("utf8");
  check(xmp && /GTS_PDFXVersion(?:>PDF\/X-4<|\s*=\s*(['"])PDF\/X-4\1)/.test(xmp), "PDF/X-4 identification is missing from XMP.");

  for (const [, object] of pdf.context.enumerateIndirectObjects()) {
    const dict = object instanceof PDFRawStream ? object.dict : object;
    if (!(dict instanceof PDFDict)) continue;
    const type = dict.get(name("Type"))?.toString();
    if (type === "/Font") {
      const subtype = dict.get(name("Subtype"))?.toString();
      if (subtype === "/Type0") continue;
      if (subtype === "/Type3") {
        check(dict.has(name("CharProcs")), "A Type 3 font has no embedded glyphs.");
      } else {
        const descriptor = dict.lookupMaybe(name("FontDescriptor"), PDFDict);
        check(["FontFile", "FontFile2", "FontFile3"].some((key) => descriptor?.has(name(key))), "A font was left unembedded.");
      }
    }
    const colorSpace = dict.get(name("ColorSpace"));
    if (colorSpace) checkColorSpace(colorSpace, pdf.context);
    const blendingSpace = dict.get(name("CS"));
    if (dict.get(name("S"))?.toString() === "/Transparency" && blendingSpace) checkColorSpace(blendingSpace, pdf.context);
  }
}

export async function createPressPdfRenderer(executablePath) {
  const executable = resolve(executablePath);
  const { stdout } = await run(executable, ["--version"], { windowsHide: true, timeout: 15_000 });
  const version = /^(\d+)\.(\d+)/.exec(stdout.trim());
  if (!version || Number(version[1]) < 10 || Number(version[1]) === 10 && Number(version[2]) < 6) {
    throw new Error("The press export worker requires Ghostscript 10.06 or later.");
  }

  return {
    async render({ artwork, job, readAsset, signal }) {
      const profile = await readAsset(job.profile_path);
      try {
        validatePrintProfile(profile);
      } catch (error) {
        throw failure("PRESS_PROFILE", error.message);
      }
      const root = await realpath(tmpdir());
      const directory = await realpath(await mkdtemp(join(root, "certifypro-pdfx-")));
      if (!/^certifypro-pdfx-[a-z0-9]+$/i.test(relative(root, directory))) throw new Error("Invalid press export scratch directory.");
      try {
        await Promise.all([
          writeFile(join(directory, "source.pdf"), artwork),
          writeFile(join(directory, "profile.icc"), profile),
          writeFile(join(directory, "intent.ps"), definition + "\n"),
        ]);
        await run(executable, [
          "-dSAFER", "--permit-file-read=profile.icc", "-dBATCH", "-dNOPAUSE", "-dPDFSTOPONERROR",
          "-sDEVICE=pdfwrite", "-dPDFX=4", "-dCompatibilityLevel=1.6", "-dPDFACompatibilityPolicy=2",
          "-sColorConversionStrategy=CMYK", "-sOutputICCProfile=profile.icc", "-dPreserveSeparation=false",
          "-dAutoRotatePages=/None", "-dDownsampleColorImages=false", "-dDownsampleGrayImages=false",
          "-dDownsampleMonoImages=false", "-dAutoFilterColorImages=false", "-dColorImageFilter=/FlateEncode",
          "-dAutoFilterGrayImages=false", "-dGrayImageFilter=/FlateEncode", "-sOutputFile=press.pdf",
          "intent.ps", "source.pdf",
        ], { cwd: directory, windowsHide: true, signal, maxBuffer: 4 * 1024 * 1024 });
        const exported = await readFile(join(directory, "press.pdf"));
        try {
          await checkPressPdf(artwork, exported, profile, job.pages_total);
        } catch (error) {
          throw failure("PRESS_PREFLIGHT", error.message);
        }
        signal.throwIfAborted();
        return exported;
      } finally {
        // This directory was allocated above for this conversion alone.
        await rm(directory, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 });
      }
    },
  };
}

