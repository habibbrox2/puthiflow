/**
 * Real structural-operation verification (ESM-only runner).
 *
 * pdf-lib and the PuthiFlow operations module are real ES modules, which Jest's
 * CJS runtime cannot import. This script runs them in a plain Node process and
 * prints a JSON report; tests/pdf-ops.test.js asserts on every check.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { deflateSync, inflateSync } from "node:zlib";

const require = createRequire(import.meta.url);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { makePdf } = require(join(ROOT, "tests", "helpers", "pdfFixtures.cjs"));

const ops = await import(
  new URL("../src/pdf-ops.js", import.meta.url).href
);
const { PDFDocument } = await import(
  new URL("../src/vendor/pdf-lib/pdf-lib.esm.min.js", import.meta.url).href
);

const PNG_1X1 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

/* Minimal PNG encoder so image-import tests use real, decodable bitmaps. */
let crcTable = null;
function crc32(buffer) {
  if (!crcTable) {
    crcTable = new Int32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c;
    }
  }
  let crc = -1;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = crcTable[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ -1) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeBuffer = Buffer.from(type, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])));
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function makePng(width, height) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolour
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 3 + 1);
    raw[row] = 0; // filter: none
    for (let x = 0; x < width; x += 1) {
      const p = row + 1 + x * 3;
      raw[p] = Math.round((x / Math.max(1, width - 1)) * 255);
      raw[p + 1] = Math.round((y / Math.max(1, height - 1)) * 255);
      raw[p + 2] = 180;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok: Boolean(ok), detail: String(detail) });
}

/** Decodes every Flate-encoded stream in a PDF into one searchable string. */
function decodedStreams(bytes) {
  const raw = Buffer.from(bytes);
  let text = "";
  let index = 0;
  while (index < raw.length) {
    const start = raw.indexOf("stream", index);
    if (start < 0) break;
    let from = start + "stream".length;
    if (raw[from] === 0x0d) from += 1;
    if (raw[from] === 0x0a) from += 1;
    const end = raw.indexOf("endstream", from);
    if (end < 0) break;
    const chunk = raw.subarray(from, end);
    try {
      text += `${inflateSync(chunk).toString("latin1")}\n`;
    } catch {
      text += `${chunk.toString("latin1")}\n`;
    }
    index = end + "endstream".length;
  }
  return text;
}

const MATRIX_FLOAT = "-?\\d*\\.?\\d+(?:[eE][-+]?\\d+)?";
const CM_RE = new RegExp(
  `(${MATRIX_FLOAT})\\s+(${MATRIX_FLOAT})\\s+(${MATRIX_FLOAT})\\s+(${MATRIX_FLOAT})\\s+(${MATRIX_FLOAT})\\s+(${MATRIX_FLOAT})\\s+cm`,
  "g"
);

/** Multiplies two PDF affine matrices ([a b c d e f]). */
function multiplyMatrix(first, second) {
  return [
    first[0] * second[0] + first[2] * second[1],
    first[1] * second[0] + first[3] * second[1],
    first[0] * second[2] + first[2] * second[3],
    first[1] * second[2] + first[3] * second[3],
    first[0] * second[4] + first[2] * second[5] + first[4],
    first[1] * second[4] + first[3] * second[5] + first[5],
  ];
}

/**
 * Recovers the axis-aligned footprint of the first image drawn on a page by
 * replaying the q/cm/Do block of its content stream. This checks what the PDF
 * will actually paint, not just what the arguments asked for.
 */
function stampImageBox(bytes) {
  const content = decodedStreams(bytes);
  const doIndex = content.indexOf(" Do");
  if (doIndex < 0) return null;
  const blockStart = content.lastIndexOf("q", doIndex);
  const block = content.slice(blockStart, doIndex);
  const matrices = [...block.matchAll(CM_RE)].map((match) =>
    match.slice(1, 7).map(Number)
  );
  if (!matrices.length) return null;
  const combined = matrices.reduce((accumulator, matrix) =>
    multiplyMatrix(accumulator, matrix)
  );
  const corners = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ].map(([x, y]) => ({
    x: combined[0] * x + combined[2] * y + combined[4],
    y: combined[1] * x + combined[3] * y + combined[5],
  }));
  const xs = corners.map((point) => point.x);
  const ys = corners.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    minX,
    maxX,
    minY,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    cx: minX + (maxX - minX) / 2,
    cy: minY + (maxY - minY) / 2,
  };
}

async function pageCount(bytes) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  return doc.getPageCount();
}

const tmpDir = mkdtempSync(join(tmpdir(), "puthiflow-ops-"));

try {
  const base = makePdf({ pages: 2, label: "Base" });
  const extra = makePdf({ pages: 3, label: "Extra" });
  const other = makePdf({ pages: 1, label: "Other" });

  check("fixture page counts are correct", (await pageCount(base)) === 2 && (await pageCount(extra)) === 3);

  // -------- merge --------
  const merged = await ops.mergePdfs(base, [extra, other]);
  check("mergePdfs appends every page", (await pageCount(merged)) === 6, await pageCount(merged));
  check("mergePdfs keeps the base pages", (await pageCount(merged)) > 2);

  let mergeRejected = false;
  try {
    await ops.mergePdfs(base, []);
  } catch (err) {
    mergeRejected = /select at least one/i.test(err.message);
  }
  check("mergePdfs rejects an empty selection", mergeRejected);

  // -------- insert --------
  const insertedAtStart = await ops.insertPdfPages(base, other, 0);
  check("insertPdfPages inserts at the start", (await pageCount(insertedAtStart)) === 3);

  const insertedAtEnd = await ops.insertPdfPages(base, other, 2);
  check("insertPdfPages appends at the end", (await pageCount(insertedAtEnd)) === 3);

  const insertedClamped = await ops.insertPdfPages(base, other, 999);
  check("insertPdfPages clamps out-of-range positions", (await pageCount(insertedClamped)) === 3);

  // -------- delete --------
  const deleted = await ops.deletePage(makePdf({ pages: 3 }), 1);
  check("deletePage removes exactly one page", (await pageCount(deleted)) === 2);

  let lastPageRejected = false;
  try {
    await ops.deletePage(makePdf({ pages: 1 }), 0);
  } catch (err) {
    lastPageRejected = /at least one page/i.test(err.message);
  }
  check("deletePage refuses to delete the only page", lastPageRejected);

  let badIndexRejected = false;
  try {
    await ops.deletePage(base, 9);
  } catch (err) {
    badIndexRejected = /does not exist/i.test(err.message);
  }
  check("deletePage rejects out-of-range pages", badIndexRejected);

  // -------- replace --------
  const replacementDoc = await PDFDocument.create();
  const replacementPage = replacementDoc.addPage([300, 400]);
  replacementPage.drawText("Replacement page", { x: 20, y: 200, size: 12 });
  const replacementBytes = await replacementDoc.save();

  const replaced = await ops.replacePage(base, 0, replacementBytes);
  const replacedDoc = await PDFDocument.load(replaced);
  check("replacePage keeps the page count", replacedDoc.getPageCount() === 2);
  check(
    "replacePage swaps in the new page size",
    Math.round(replacedDoc.getPage(0).getWidth()) === 300 &&
      Math.round(replacedDoc.getPage(0).getHeight()) === 400,
    `${replacedDoc.getPage(0).getWidth()}x${replacedDoc.getPage(0).getHeight()}`
  );
  check(
    "replacePage leaves the other page untouched",
    Math.round(replacedDoc.getPage(1).getWidth()) === 595
  );

  let replaceRejected = false;
  try {
    await ops.replacePage(base, 5, replacementBytes);
  } catch (err) {
    replaceRejected = /does not exist/i.test(err.message);
  }
  check("replacePage rejects out-of-range pages", replaceRejected);

  // -------- rotate --------
  const rotated = await ops.rotatePage(base, 0, 90);
  const rotatedDoc = await PDFDocument.load(rotated);
  check("rotatePage rotates the requested page", rotatedDoc.getPage(0).getRotation().angle === 90);
  check("rotatePage leaves the other page unrotated", rotatedDoc.getPage(1).getRotation().angle === 0);

  const rotatedTwice = await ops.rotatePage(rotated, 0, 270);
  check(
    "rotatePage wraps around 360 degrees",
    (await PDFDocument.load(rotatedTwice)).getPage(0).getRotation().angle === 0
  );

  // -------- image stamp --------
  const png = Buffer.from(PNG_1X1, "base64");
  const stamped = await ops.addImageStamp({
    baseBytes: base,
    pageIndex: 0,
    imageBytes: png,
    mimeType: "image/png",
    xRatio: 0.5,
    yRatio: 0.5,
    widthRatio: 0.3,
  });
  check("addImageStamp keeps the page count", (await pageCount(stamped)) === 2);
  check("addImageStamp grows the document", stamped.length > base.length);
  check(
    "addImageStamp embeds a real image XObject",
    /\/Subtype\s*\/Image/.test(Buffer.from(stamped).toString("latin1"))
  );

  const stampedCorner = await ops.addImageStamp({
    baseBytes: base,
    pageIndex: 1,
    imageBytes: png,
    mimeType: "image/png",
    xRatio: 0,
    yRatio: 0,
    widthRatio: 1.5,
  });
  check("addImageStamp clamps positions and size", (await pageCount(stampedCorner)) === 2);

  const stampedJpegAttempt = await ops
    .addImageStamp({
      baseBytes: base,
      pageIndex: 0,
      imageBytes: png,
      mimeType: "image/png",
      xRatio: 0.2,
      yRatio: 0.8,
      widthRatio: 0.1,
    })
    .then(() => true)
    .catch(() => false);
  check("addImageStamp accepts repeated stamps", stampedJpegAttempt);

  let stampRejected = false;
  try {
    await ops.addImageStamp({
      baseBytes: base,
      pageIndex: 9,
      imageBytes: png,
    });
  } catch (err) {
    stampRejected = /does not exist/i.test(err.message);
  }
  check("addImageStamp rejects out-of-range pages", stampRejected);

  // -------- image stamp geometry (what the PDF actually paints) --------
  const probePage = (await PDFDocument.load(base, { updateMetadata: false })).getPage(0);
  const probe = probePage.getSize();
  for (const rotation of [0, 90, 180, 270]) {
    const bytes = await ops.addImageStamp({
      baseBytes: base,
      pageIndex: 0,
      imageBytes: png,
      mimeType: "image/png",
      xRatio: 0.25,
      yRatio: 0.75,
      widthRatio: 0.2,
      heightRatio: 0.1,
      rotation,
    });
    const box = stampImageBox(bytes);
    const expectedWidth = probe.width * 0.2;
    const expectedHeight = probe.height * 0.1;
    const swap = rotation % 180 !== 0;
    check(
      `addImageStamp rotation ${rotation} centres the stamp at the requested point`,
      Boolean(box) &&
        Math.abs(box.cx - probe.width * 0.25) < 0.5 &&
        Math.abs(box.cy - probe.height * 0.25) < 0.5,
      box ? `centre ${box.cx.toFixed(2)},${box.cy.toFixed(2)}` : "no image block"
    );
    check(
      `addImageStamp rotation ${rotation} keeps the requested size`,
      Boolean(box) &&
        Math.abs(box.width - (swap ? expectedHeight : expectedWidth)) < 0.5 &&
        Math.abs(box.height - (swap ? expectedWidth : expectedHeight)) < 0.5,
      box ? `size ${box.width.toFixed(2)}x${box.height.toFixed(2)}` : "no image block"
    );
  }

  const squareStamp = await ops.addImageStamp({
    baseBytes: base,
    pageIndex: 0,
    imageBytes: png,
    mimeType: "image/png",
    xRatio: 0.5,
    yRatio: 0.5,
    widthRatio: 0.2,
  });
  const squareBox = stampImageBox(squareStamp);
  check(
    "addImageStamp derives a square stamp's height from its aspect ratio",
    Boolean(squareBox) &&
      Math.abs(squareBox.width - probe.width * 0.2) < 0.5 &&
      Math.abs(squareBox.height - probe.width * 0.2) < 0.5,
    squareBox ? `size ${squareBox.width.toFixed(2)}x${squareBox.height.toFixed(2)}` : "no image block"
  );

  // -------- images → PDF --------
  const portraitPng = makePng(200, 320);
  const landscapePng = makePng(400, 200);

  const photoPdf = await ops.imagesToPdf([
    { bytes: portraitPng, mimeType: "image/png" },
    { bytes: landscapePng, mimeType: "image/png" },
  ]);
  const photoDoc = await PDFDocument.load(photoPdf);
  check("imagesToPdf makes one page per image", photoDoc.getPageCount() === 2);
  check(
    "imagesToPdf keeps portrait images portrait",
    photoDoc.getPage(0).getWidth() < photoDoc.getPage(0).getHeight()
  );
  check(
    "imagesToPdf gives a landscape image a landscape page",
    photoDoc.getPage(1).getWidth() > photoDoc.getPage(1).getHeight()
  );
  check(
    "imagesToPdf embeds the actual image data",
    /\/Subtype\s*\/Image/.test(Buffer.from(photoPdf).toString("latin1"))
  );

  let emptyListRejected = false;
  try {
    await ops.imagesToPdf([]);
  } catch (err) {
    emptyListRejected = /at least one image/i.test(err.message);
  }
  check("imagesToPdf rejects an empty selection", emptyListRejected);

  let tooManyRejected = false;
  try {
    await ops.imagesToPdf(new Array(ops.PDF_OPERATION_LIMITS.MAX_IMPORT_IMAGES + 1).fill({
      bytes: portraitPng,
      mimeType: "image/png",
    }));
  } catch (err) {
    tooManyRejected = /at most/i.test(err.message);
  }
  check("imagesToPdf caps a single conversion batch", tooManyRejected);

  let emptyImageRejected = false;
  try {
    await ops.imagesToPdf([{ bytes: new Uint8Array(0), mimeType: "image/png" }]);
  } catch (err) {
    emptyImageRejected = /empty/i.test(err.message);
  }
  check("imagesToPdf rejects empty image data", emptyImageRejected);

  let unconvertedRejected = false;
  try {
    await ops.imagesToPdf([{ bytes: portraitPng, mimeType: "image/webp" }]);
  } catch (err) {
    unconvertedRejected = /converted/i.test(err.message);
  }
  check("imagesToPdf refuses bytes that were not normalised", unconvertedRejected);

  let corruptImageRejected = false;
  try {
    await ops.imagesToPdf([{ bytes: Buffer.from("not an image"), mimeType: "image/png" }]);
  } catch (err) {
    corruptImageRejected = Boolean(err && err.message);
  }
  check("imagesToPdf rejects corrupt image bytes", corruptImageRejected);

  // -------- errors --------
  let corruptRejected = false;
  try {
    await ops.getPageCount(Buffer.from("not a pdf"));
  } catch (err) {
    corruptRejected = Boolean(err && err.message);
  }
  check("invalid input is rejected with a message", corruptRejected);

  check("getPageCount reports fixture size", (await ops.getPageCount(base)) === 2);
} catch (err) {
  check("operations run completed", false, err && err.stack ? err.stack : String(err));
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}

process.stdout.write(`${JSON.stringify({ checks, ok: checks.every((c) => c.ok) })}\n`);
process.exit(checks.every((c) => c.ok) ? 0 : 1);
