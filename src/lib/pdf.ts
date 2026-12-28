// PDF extraction via Mozilla's pdfjs-dist (Node-compatible legacy build).
//
// We extract two things per PDF:
//   1. Text  — concatenated from each page via getTextContent()
//   2. Images — embedded image XObjects, surfaced through pdfjs's
//      page.objs cache. Each image is encoded as PNG (using pngjs) and
//      written under <data dir>/notebooks/<id>/images/<sourceId>/.
//
// We deliberately ignore bitmaps with `kind` values we don't know how to
// safely encode (mostly the obscure 1bpp greyscale variants); those are
// rare in modern PDFs.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
// Importing the worker module registers it on `globalThis.pdfjsWorker`,
// which pdf.js then runs in-process. That avoids pointing it at a file in
// node_modules, which doesn't exist inside a compiled binary.
import "pdfjs-dist/legacy/build/pdf.worker.mjs";
import { PNG } from "pngjs";
import { errorMessage, getLogger } from "./logger.ts";
import type { SourceImage } from "./types.ts";

const log = getLogger("pdf");

/** An object pdf.js never delivers would otherwise hang the upload. */
const IMAGE_TIMEOUT_MS = 5_000;
/** Enough for a report; stops a scanned book filling the disk. */
const MAX_IMAGES = 60;

/** Bitmap kinds emitted by pdfjs (see src/shared/util.js). */
const ImageKind = { GRAYSCALE_1BPP: 1, RGB_24BPP: 2, RGBA_32BPP: 3 } as const;

interface ExtractResult {
  text: string;
  pageCount: number;
  images: SourceImage[];
}

interface PdfImage {
  width: number;
  height: number;
  // RGB(A) interleaved or 1bpp packed.
  data: Uint8Array | Uint8ClampedArray;
  kind: number;
}

/**
 * Convert a pdfjs image bitmap into a PNG buffer using pngjs. Returns null
 * if the bitmap kind is one we don't handle (rare).
 */
function bitmapToPng(img: PdfImage): Buffer | null {
  if (img.kind !== ImageKind.RGB_24BPP && img.kind !== ImageKind.RGBA_32BPP) {
    return null;
  }
  const png = new PNG({ width: img.width, height: img.height });
  if (img.kind === ImageKind.RGBA_32BPP) {
    png.data = Buffer.from(
      img.data.buffer,
      img.data.byteOffset,
      img.data.byteLength,
    );
  } else {
    // RGB → RGBA (pngjs needs 4 bytes per pixel).
    const out = Buffer.alloc(img.width * img.height * 4);
    for (let i = 0, o = 0; i < img.data.length; i += 3, o += 4) {
      out[o] = img.data[i];
      out[o + 1] = img.data[i + 1];
      out[o + 2] = img.data[i + 2];
      out[o + 3] = 0xff;
    }
    png.data = out;
  }
  return PNG.sync.write(png);
}

type PdfPage = pdfjs.PDFPageProxy;

/** Resolve an image operand. Inline images carry the bitmap itself; the
 *  rest are ids into the page's (or, for "g_…", the document's) object
 *  store, which calls back once the object has been decoded. */
function loadBitmap(page: PdfPage, ref: unknown): Promise<PdfImage | null> {
  if (typeof ref !== "string") {
    return Promise.resolve((ref as PdfImage | null) ?? null);
  }
  const store = ref.startsWith("g_") ? page.commonObjs : page.objs;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), IMAGE_TIMEOUT_MS);
    store.get(ref, (img: PdfImage | null) => {
      clearTimeout(timer);
      resolve(img);
    });
  });
}

export async function extractPdf(
  bytes: Uint8Array,
  imagesOutDir?: string,
): Promise<ExtractResult> {
  // pdfjs mutates the buffer; pass a copy.
  const data = bytes.slice();
  const loadingTask = pdfjs.getDocument({
    data,
    useSystemFonts: true,
  });
  const pdf = await loadingTask.promise;
  const pageTexts: string[] = [];
  const images: SourceImage[] = [];

  if (imagesOutDir) await mkdir(imagesOutDir, { recursive: true });

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);

    // Text.
    try {
      const tc = await page.getTextContent();
      const txt = (tc.items as Array<{ str?: string }>)
        .map((it) => it.str ?? "")
        .filter((s) => s.length > 0)
        .join(" ");
      pageTexts.push(txt);
    } catch {
      pageTexts.push("");
    }

    // Images.
    if (imagesOutDir) {
      try {
        const ops = await page.getOperatorList();
        let imgIdx = 0;
        for (
          let i = 0;
          i < ops.fnArray.length && images.length < MAX_IMAGES;
          i++
        ) {
          const fn = ops.fnArray[i];
          if (
            fn !== pdfjs.OPS.paintImageXObject &&
            fn !== pdfjs.OPS.paintInlineImageXObject
          )
            continue;
          const bitmap = await loadBitmap(page, ops.argsArray[i][0]);
          if (!bitmap?.data) continue;
          const png = bitmapToPng(bitmap);
          if (!png) continue;
          imgIdx += 1;
          const filename = `page-${p}-img-${imgIdx}.png`;
          await writeFile(join(imagesOutDir, filename), png);
          images.push({
            filename,
            page: p,
            width: bitmap.width,
            height: bitmap.height,
          });
        }
      } catch (err) {
        // Best-effort: the text is what matters.
        log.warn("image extraction failed", {
          page: p,
          error: errorMessage(err),
        });
      }
    }

    page.cleanup();
  }
  const pageCount = pdf.numPages;
  await loadingTask.destroy();

  return { text: pageTexts.join("\n\n"), pageCount, images };
}
