// Invisible OCR text layer.
//
// Lives in the main process: pdf-lib's standard fonts cover WinAnsi only, so
// Bengali needs an embedded Unicode font, and font embedding needs fontkit,
// which is a Node dependency. The renderer sends runs already mapped into PDF
// user space and gets new PDF bytes back.
//
// pdf-lib writes no ToUnicode map for embedded fonts, so a reader would see raw
// glyph ids instead of Bengali. `buildToUnicodeCMap` builds one from fontkit's
// glyph table, which is what makes the layer searchable after saving.
//
// pdf-lib shapes text with fontkit. Bengali shaping moves a vowel sign in front
// of its consonant (লেখা leaves the page as েলখা), so a reader copied the
// visible order and text search missed words like লেখা. Invisible text needs no
// layout, so Bengali runs are written glyph by glyph in writing order instead.
// Search and copy then return the word as it is written.

const fs = require("fs");
const {
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFHexString,
  StandardFonts,
  TextRenderingMode,
  beginText,
  endText,
  moveText,
  rgb,
  setFontAndSize,
  setTextRenderingMode,
  showText,
} = require("pdf-lib");
const fontkit = require("fontkit");

const MAX_RUNS = 20000;
const MAX_RUN_TEXT = 400;
const BENGALI_RE = /[\u0980-\u09ff]/;

/** Character ranges the embedded fonts may keep; everything else becomes a space. */
const WINANSI_RANGES = [
  [0x20, 0x7e],
  [0xa0, 0xff],
  [0x2013, 0x2014],
  [0x2018, 0x201d],
  [0x2022, 0x2022],
  [0x2026, 0x2026],
];
const BENGALI_RANGES = [[0x0980, 0x09ff]];

function keepRunText(text, ranges) {
  let out = "";
  for (const char of String(text)) {
    const code = char.codePointAt(0);
    out += ranges.some(([from, to]) => code >= from && code <= to) ? char : " ";
  }
  return out.replace(/ {2,}/g, " ").trim();
}

const hex4 = (value) => value.toString(16).toUpperCase().padStart(4, "0");

/**
 * Turns text into glyph ids in writing order, without fontkit's shaping.
 *
 * @param {object} fontkitFont - opened fontkit font
 * @returns {(text: string) => {hex: string, advance: number}} encoder; `hex` is
 *   the glyph id string for a text-showing operator, `advance` the width in
 *   font units.
 */
function makeGlyphEncoder(fontkitFont) {
  const space = fontkitFont.glyphForCodePoint(0x20);
  const cache = new Map();
  return function encode(text) {
    let hex = "";
    let advance = 0;
    for (const char of text) {
      const codePoint = char.codePointAt(0);
      let glyph = cache.get(codePoint);
      if (glyph === undefined) {
        glyph = fontkitFont.glyphForCodePoint(codePoint) || space;
        cache.set(codePoint, glyph);
      }
      if (!glyph || !glyph.id) glyph = space;
      hex += hex4(glyph.id);
      advance += glyph ? glyph.advanceWidth : 0;
    }
    return { hex, advance };
  };
}

function buildToUnicodeCMap(fontkitFont, texts) {
  const space = fontkitFont.glyphForCodePoint(0x20);
  const glyphs = new Map();
  for (const text of texts) {
    for (const char of text) {
      const codePoint = char.codePointAt(0);
      // A character the font lacks falls back to the space glyph, so the space
      // entry must stay; otherwise a reader shows a control code between words.
      const glyph = fontkitFont.glyphForCodePoint(codePoint) || space;
      if (!glyph || !glyph.id) continue;
      glyphs.set(glyph.id, [codePoint]);
    }
  }
  if (!glyphs.size) return null;

  const entries = [...glyphs.entries()].map(
    ([id, codePoints]) => `<${hex4(id)}> <${codePoints.map(hex4).join("")}>`
  );
  const blocks = [];
  // The PDF spec allows at most 100 entries in one bfchar block.
  for (let i = 0; i < entries.length; i += 100) {
    const chunk = entries.slice(i, i + 100);
    blocks.push(`${chunk.length} beginbfchar`, ...chunk, "endbfchar");
  }
  const lines = [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /Adobe-Identity-UCS def",
    "/CMapType 2 def",
    "1 begincodespacerange",
    "<0000> <FFFF>",
    "endcodespacerange",
    ...blocks,
    "endcmap",
    "CMapName currentdict /CMap defineresource pop",
    "end",
    "end",
  ];
  return Buffer.from(lines.join("\n"), "latin1");
}

/**
 * Lays recognised text back over the pages as invisible text.
 *
 * @param {Uint8Array|ArrayBuffer} bytes - source PDF bytes
 * @param {Array<{page: number, x: number, y: number, size?: number, width?: number, text: string}>} runs
 *   `page` is a zero-based index, `y` the baseline, `width` the width the line
 *   occupied on the page.
 * @param {{fontPath: string}} options - path of the Bengali TrueType font
 * @returns {Promise<Uint8Array>} PDF bytes carrying the invisible text layer
 */
async function addOcrTextLayer(bytes, runs, { fontPath }) {
  if (!Array.isArray(runs) || !runs.length) throw new Error("No OCR text supplied.");
  if (runs.length > MAX_RUNS) throw new Error("Too many OCR lines to place.");
  if (typeof fontPath !== "string" || !fontPath) throw new Error("No OCR font supplied.");

  const doc = await PDFDocument.load(
    bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes),
    { ignoreEncryption: true }
  );
  doc.registerFontkit(fontkit);
  const pageCount = doc.getPageCount();

  const placements = [];
  const bengaliTexts = [];
  for (const run of runs) {
    if (!run || typeof run !== "object") continue;
    if (!Number.isInteger(run.page) || run.page < 0 || run.page >= pageCount) continue;
    if (!Number.isFinite(run.x) || !Number.isFinite(run.y)) continue;
    if (typeof run.text !== "string") continue;
    const raw = run.text.slice(0, MAX_RUN_TEXT);
    const bengali = BENGALI_RE.test(raw);
    const text = keepRunText(
      raw,
      bengali ? [...WINANSI_RANGES, ...BENGALI_RANGES] : WINANSI_RANGES
    );
    if (!text) continue;
    if (bengali) bengaliTexts.push(text);
    placements.push({
      page: run.page,
      x: run.x,
      y: run.y,
      size: Number.isFinite(run.size) ? run.size : null,
      width: Number.isFinite(run.width) ? run.width : null,
      text,
      bengali,
    });
  }
  if (!placements.length) throw new Error("None of the recognised text could be placed.");

  const latinFont = await doc.embedFont(StandardFonts.Helvetica);
  const fontBytes = bengaliTexts.length ? fs.readFileSync(fontPath) : null;
  const bengaliFont = fontBytes ? await doc.embedFont(fontBytes, { subset: false }) : null;
  if (bengaliFont) await bengaliFont.embed();

  const openFont = fontBytes ? fontkit.create(fontBytes) : null;
  const encodeBengali = openFont ? makeGlyphEncoder(openFont) : null;
  const fontKeys = new Map();

  for (const placement of placements) {
    const page = doc.getPage(placement.page);
    const referenceSize =
      placement.size === null ? 12 : Math.min(Math.max(placement.size, 4), 200);

    if (placement.bengali && encodeBengali) {
      // Writing order, not visual order: this is what makes the word searchable.
      const encoded = encodeBengali(placement.text);
      let size = referenceSize;
      if (placement.width !== null && placement.width > 0 && encoded.advance > 0) {
        const fitted = (placement.width * openFont.unitsPerEm) / encoded.advance;
        size = Math.min(Math.max(fitted, 4), 200);
      }
      let fontKey = fontKeys.get(placement.page);
      if (!fontKey) {
        fontKey = page.node.newFontDictionary(bengaliFont.name, bengaliFont.ref);
        fontKeys.set(placement.page, fontKey);
      }
      page.pushOperators(
        beginText(),
        setFontAndSize(fontKey, size),
        setTextRenderingMode(TextRenderingMode.Invisible),
        moveText(placement.x, placement.y),
        showText(PDFHexString.of(encoded.hex)),
        endText()
      );
      continue;
    }

    const font = latinFont;
    let size = referenceSize;
    if (placement.width !== null && placement.width > 0) {
      const atReference = font.widthOfTextAtSize(placement.text, 100);
      if (atReference > 0) {
        size = Math.min(Math.max((placement.width * 100) / atReference, 4), 200);
      }
    }
    try {
      page.drawText(placement.text, {
        x: placement.x,
        y: placement.y,
        size,
        font,
        color: rgb(0, 0, 0),
        opacity: 0,
      });
    } catch (_) {
      // One line the font cannot lay out must not cost the rest of the page.
    }
  }

  if (bengaliFont) {
    const fontDict = doc.context.lookup(bengaliFont.ref);
    const cmap = buildToUnicodeCMap(openFont, bengaliTexts);
    if (fontDict && cmap) {
      const dict = doc.context.obj({});
      dict.set(PDFName.of("Length"), doc.context.obj(cmap.length));
      const ref = doc.context.register(PDFRawStream.of(dict, new Uint8Array(cmap)));
      fontDict.set(PDFName.of("ToUnicode"), ref);
    }
  }

  return doc.save();
}

module.exports = { addOcrTextLayer, buildToUnicodeCMap, makeGlyphEncoder, MAX_RUNS };
