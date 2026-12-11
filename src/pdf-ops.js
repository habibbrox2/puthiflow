// PuthiFlow structural PDF operations.
//
// All functions are pure: they take PDF bytes in and return new PDF bytes out.
// pdf.js can render and annotate, but it cannot merge documents or add raster
// images to pages, so those operations are done with the vendored pdf-lib
// bundle and then handed back to the viewer for rendering.
//
// Coordinate convention for image stamps:
//   xRatio    centre of the stamp: 0 = left edge, 1 = right edge
//   yRatio    centre of the stamp: 0 = top edge, 1 = bottom edge (screen order)
//   widthRatio / heightRatio are fractions of the unrotated page size
//   rotation  degrees counter-clockwise about the stamp's centre
import { PDFDocument, degrees } from "./vendor/pdf-lib/pdf-lib.esm.min.js";
import { clampCenterForRotation } from "./editor-geometry.js";
import {
  describeFormFields,
  formDataFromFields,
  hasFillableFields,
} from "./form-fields.js";

const MAX_PAGES = 5000;
const MAX_STAMP_WIDTH_RATIO = 1;
const MIN_STAMP_WIDTH_RATIO = 0.02;
const MAX_STAMP_HEIGHT_RATIO = 1;
const MAX_IMPORT_IMAGES = 200;
const A4_PORTRAIT = [595.28, 841.89];
const IMPORT_MARGIN = 24;

/** Only these two can be embedded byte-for-byte; everything else is re-encoded. */
const NATIVE_IMAGE_MIME_RE = /^image\/(png|jpe?g)$/i;

function toBytes(bytes) {
  if (bytes instanceof Uint8Array) return bytes;
  if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
  if (Array.isArray(bytes)) return new Uint8Array(bytes);
  throw new Error("Expected PDF data as bytes.");
}

async function openPdf(bytes, options = {}) {
  const doc = await PDFDocument.load(toBytes(bytes), {
    updateMetadata: false,
    ignoreEncryption: false,
    ...options,
  });
  if (doc.getPageCount() > MAX_PAGES) {
    throw new Error(`This document has too many pages (limit ${MAX_PAGES}).`);
  }
  return doc;
}

function assertPageIndex(doc, index) {
  const count = doc.getPageCount();
  if (!Number.isInteger(index) || index < 0 || index >= count) {
    throw new Error(`Page ${index + 1} does not exist.`);
  }
}

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(value, min), max);
}

function describeError(err) {
  const message = err && err.message ? err.message : String(err);
  if (/encrypt/i.test(message)) {
    return new Error("This PDF is password protected, so it cannot be edited.");
  }
  return new Error(message);
}

/** Number of pages in a PDF, without keeping it loaded. */
export async function getPageCount(bytes) {
  try {
    const doc = await openPdf(bytes);
    return doc.getPageCount();
  } catch (err) {
    throw describeError(err);
  }
}

/**
 * Appends every page of each extra PDF to the base document.
 * The base document keeps its metadata, outline and form fields.
 */
export async function mergePdfs(baseBytes, extraBytesList) {
  if (!Array.isArray(extraBytesList) || extraBytesList.length === 0) {
    throw new Error("Select at least one PDF to combine.");
  }
  try {
    const target = await openPdf(baseBytes);
    for (const extra of extraBytesList) {
      const source = await openPdf(extra, { ignoreEncryption: true });
      const copied = await target.copyPages(source, source.getPageIndices());
      for (const page of copied) target.addPage(page);
      if (target.getPageCount() > MAX_PAGES) {
        throw new Error(`The combined document would exceed ${MAX_PAGES} pages.`);
      }
    }
    return await target.save();
  } catch (err) {
    throw describeError(err);
  }
}

/**
 * Inserts every page of `insertBytes` at `index` (0-based insertion point).
 * index = 0 inserts before the first page; index = pageCount appends.
 */
export async function insertPdfPages(baseBytes, insertBytes, index) {
  try {
    const target = await openPdf(baseBytes);
    const source = await openPdf(insertBytes, { ignoreEncryption: true });
    const position = clamp(Math.trunc(index), 0, target.getPageCount());
    const copied = await target.copyPages(source, source.getPageIndices());
    copied.forEach((page, offset) => target.insertPage(position + offset, page));
    return await target.save();
  } catch (err) {
    throw describeError(err);
  }
}

/** Deletes the page at `index` (0-based). Refuses to delete the only page. */
export async function deletePage(baseBytes, index) {
  try {
    const doc = await openPdf(baseBytes);
    if (doc.getPageCount() <= 1) {
      throw new Error("A PDF must keep at least one page.");
    }
    assertPageIndex(doc, index);
    doc.removePage(index);
    return await doc.save();
  } catch (err) {
    throw describeError(err);
  }
}

/** Replaces the page at `index` with the first page of another PDF. */
export async function replacePage(baseBytes, index, replacementBytes) {
  try {
    const doc = await openPdf(baseBytes);
    assertPageIndex(doc, index);
    const source = await openPdf(replacementBytes, { ignoreEncryption: true });
    const [page] = await doc.copyPages(source, [0]);
    doc.removePage(index);
    doc.insertPage(index, page);
    return await doc.save();
  } catch (err) {
    throw describeError(err);
  }
}

/** Rotates one page by +90 / -90 / 180 degrees. */
export async function rotatePage(baseBytes, index, delta) {
  try {
    const doc = await openPdf(baseBytes);
    assertPageIndex(doc, index);
    const page = doc.getPage(index);
    const current = page.getRotation().angle || 0;
    page.setRotation(degrees((current + Number(delta || 0) + 360) % 360));
    return await doc.save();
  } catch (err) {
    throw describeError(err);
  }
}

/**
 * Draws a raster image (PNG or JPEG bytes) onto one page.
 * Returns new PDF bytes; the page count never changes.
 *
 * xRatio/yRatio address the centre of the stamp (yRatio is screen-order, 0 =
 * top). widthRatio/heightRatio are fractions of the page's unrotated size;
 * omit heightRatio to derive it from the image's own aspect ratio. rotation is
 * degrees counter-clockwise about the stamp's centre.
 */
export async function addImageStamp({
  baseBytes,
  pageIndex,
  imageBytes,
  mimeType = "image/png",
  xRatio = 0.5,
  yRatio = 0.5,
  widthRatio = 0.3,
  heightRatio = null,
  opacity = 1,
  rotation = 0,
}) {
  try {
    const doc = await openPdf(baseBytes);
    assertPageIndex(doc, pageIndex);
    const page = doc.getPage(pageIndex);
    const { width, height } = page.getSize();

    const bytes = toBytes(imageBytes);
    if (bytes.byteLength === 0) throw new Error("The image is empty.");

    const isJpeg = /jpe?g/i.test(String(mimeType));
    const image = isJpeg
      ? await doc.embedJpg(bytes)
      : await doc.embedPng(bytes);

    const fraction = clamp(
      Number(widthRatio),
      MIN_STAMP_WIDTH_RATIO,
      MAX_STAMP_WIDTH_RATIO
    );
    const drawWidth = width * fraction;
    const naturalRatio = image.height / image.width || 1;
    // An explicit heightRatio wins (free-form resize); otherwise the natural
    // aspect ratio decides, capped so a tall image never leaves the page.
    const drawHeight =
      heightRatio === null || heightRatio === undefined || !Number.isFinite(Number(heightRatio))
        ? Math.min(drawWidth * naturalRatio, height)
        : height *
          clamp(Number(heightRatio), MIN_STAMP_WIDTH_RATIO, MAX_STAMP_HEIGHT_RATIO);

    // xRatio/yRatio address the CENTRE of the stamp (yRatio is screen-order:
    // 0 = top of the page), which is what the on-page overlay manipulates.
    const requestedCenter = {
      x: width * clamp(Number(xRatio), 0, 1),
      y: height * (1 - clamp(Number(yRatio), 0, 1)),
    };
    const rot = ((Math.round(Number(rotation) || 0) % 360) + 360) % 360;
    const center = clampCenterForRotation(
      requestedCenter,
      { width: drawWidth, height: drawHeight },
      rot,
      { width, height }
    );

    // pdf-lib rotates the image about its anchor (x, y) — the local origin of
    // the bitmap — so back off by the rotated half-size to keep the visual
    // centre on `center`.
    const radians = (rot * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const x = center.x - ((drawWidth / 2) * cos - (drawHeight / 2) * sin);
    const y = center.y - ((drawWidth / 2) * sin + (drawHeight / 2) * cos);

    page.drawImage(image, {
      x,
      y,
      width: drawWidth,
      height: drawHeight,
      opacity: clamp(Number(opacity), 0.05, 1),
      ...(rot !== 0 ? { rotate: degrees(rot) } : {}),
    });

    return await doc.save();
  } catch (err) {
    throw describeError(err);
  }
}

/**
 * Builds a new PDF from raster images: one A4 page per image, image centred and
 * scaled to fit with a small margin. Landscape images get a landscape page.
 *
 * Only PNG and JPEG bytes can be embedded directly. Every other container
 * (WebP, GIF, BMP, AVIF, SVG…) is decoded by the renderer and handed in as PNG,
 * so this function stays deterministic and dependency free.
 *
 * @param {Array<{bytes: Uint8Array|ArrayBuffer, mimeType?: string}>} images
 * @returns {Promise<Uint8Array>}
 */
export async function imagesToPdf(images) {
  if (!Array.isArray(images) || images.length === 0) {
    throw new Error("Select at least one image to convert.");
  }
  if (images.length > MAX_IMPORT_IMAGES) {
    throw new Error(`Select at most ${MAX_IMPORT_IMAGES} images at once.`);
  }
  try {
    const doc = await PDFDocument.create();

    for (const entry of images) {
      const bytes = toBytes(entry && entry.bytes);
      if (bytes.byteLength === 0) throw new Error("One of the images is empty.");
      const mimeType = String((entry && entry.mimeType) || "image/png");
      if (!NATIVE_IMAGE_MIME_RE.test(mimeType)) {
        throw new Error("This image format must be converted to PNG or JPEG first.");
      }

      const image = /jpe?g/i.test(mimeType)
        ? await doc.embedJpg(bytes)
        : await doc.embedPng(bytes);

      const landscape = image.width > image.height;
      const pageWidth = landscape ? A4_PORTRAIT[1] : A4_PORTRAIT[0];
      const pageHeight = landscape ? A4_PORTRAIT[0] : A4_PORTRAIT[1];
      const page = doc.addPage([pageWidth, pageHeight]);

      const usableWidth = Math.max(pageWidth - IMPORT_MARGIN * 2, 1);
      const usableHeight = Math.max(pageHeight - IMPORT_MARGIN * 2, 1);
      const scale = Math.min(usableWidth / image.width, usableHeight / image.height);
      const drawWidth = image.width * scale;
      const drawHeight = image.height * scale;

      page.drawImage(image, {
        x: (pageWidth - drawWidth) / 2,
        y: (pageHeight - drawHeight) / 2,
        width: drawWidth,
        height: drawHeight,
      });
    }

    return await doc.save();
  } catch (err) {
    throw describeError(err);
  }
}

export const PDF_OPERATION_LIMITS = {
  MAX_PAGES,
  MAX_IMPORT_IMAGES,
  MIN_STAMP_WIDTH_RATIO,
  MAX_STAMP_WIDTH_RATIO,
};

/* ------------------------------------------------------------------ */
/* Interactive forms                                                  */
/* ------------------------------------------------------------------ */

/**
 * Lists every AcroForm field with its type, current value, page and rectangle.
 *
 * @param {Uint8Array|ArrayBuffer} bytes
 * @returns {Promise<{fields: Array<object>, json: Record<string, unknown>}>}
 */
export async function readFormFields(bytes) {
  try {
    const doc = await openPdf(bytes);
    const form = doc.getForm();
    const fields = describeFormFields(form, doc.getPages());
    return { fields, json: formDataFromFields(fields) };
  } catch (err) {
    throw describeError(err);
  }
}

/**
 * Bakes every filled field into the page content and removes the interactive
 * form, so the document can no longer be edited field-by-field.
 *
 * @param {Uint8Array|ArrayBuffer} bytes
 * @returns {Promise<Uint8Array>}
 */
export async function flattenForm(bytes) {
  try {
    const doc = await openPdf(bytes);
    const form = doc.getForm();
    const fields = describeFormFields(form, doc.getPages());
    if (!fields.length) {
      throw new Error("This PDF has no form fields to flatten.");
    }
    if (!hasFillableFields(fields)) {
      throw new Error("This PDF only has buttons or signatures; there is nothing to flatten.");
    }
    form.flatten();
    return await doc.save();
  } catch (err) {
    throw describeError(err);
  }
}

/**
 * Runs Tesseract OCR on every page of a PDF.
 * Renders each page to a 2× resolution canvas, then recognizes text.
 *
 * @param {Uint8Array|ArrayBuffer} bytes - PDF bytes
 * @param {object} [options] - OCR options
 * @param {string[]} [options.langs=['eng']] - Tesseract language(s)
 * @returns {Promise<Array<{page: number, ocrText: string, blocks: Array<object}, confidence: number}>>}
 */
export async function runOCR(bytes, options = {}) {
  const { langs = ["eng"] } = options;
  const { createWorker } = require("tesseract.js");
  const doc = await PDFDocument.load(toBytes(bytes));
  const pageCount = doc.getPageCount();
  const worker = await createWorker(...langs);

  const results = [];
  for (let i = 1; i <= pageCount; i++) {
    const page = doc.getPage(i);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas context unavailable on page " + i);
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context, viewport }).promise;

    const { data } = await worker.recognize(
      canvas,
      {},
      { text: true, blocks: true }
    );

    // Build a simple OCR text string from blocks + paragraphs + lines + words
    let fullText = "";
    let bestConfidence = 0;
    if (data.blocks && data.blocks.length) {
      for (const block of data.blocks) {
        if (block.paragraphs) {
          for (const para of block.paragraphs) {
            if (para.lines) {
              for (const line of para.lines) {
                if (line.words) {
                  for (const word of line.words) {
                    fullText += word.text + " ";
                    if (word.confidence && word.confidence > bestConfidence) {
                      bestConfidence = word.confidence;
                    }
                  }
                }
                fullText += line.text && line.text !== "" ? line.text + " " : "";
              }
            }
            if (para.text && para.text !== "") {
              fullText += para.text + " ";
            }
          }
        }
        if (block.text && block.text !== "") {
          fullText += block.text + " ";
        }
      }
    }
    if (!fullText.trim()) fullText = data.text || "";

    results.push({
      page: i,
      ocrText: fullText.trim(),
      blocks: data.blocks || [],
      confidence: bestConfidence / 100,
    });
  }

  await worker.terminate();
  return results;
}

/**
 * Assembles a searchable PDF from OCR results.
 * Each page gets the OCR text drawn on top as selectable text content.
 *
 * @param {Array<{page: number, ocrText: string, blocks: Array<object}, confidence: number}> ocrResults
 * @param {{width: number, height: number}} pageSize - Physical page size in points (e.g. [595.28, 841.89] for A4 portrait)
 * @returns {Promise<Uint8Array>} New PDF bytes with text layer
 */
export async function assembleSearchablePdf(ocrResults, pageSize = [595.28, 841.89]) {
  const { PDFDocument, rgb } = require("pdf-lib");
  const doc = await PDFDocument.create();

  for (const r of ocrResults) {
    const page = doc.addPage(pageSize);
    page.drawText(r.ocrText, {
      x: 50,
      y: page.size.height - 50,
      size: 12,
      color: rgb(0, 0, 0),
    });
  }

  return await doc.save();
}
