/**
 * E0 synthetic PDF corpus for the editor roadmap (docs/EDITOR_INTERACTION_SPEC.md).
 *
 * Generates deterministic fixtures with the vendored pdf-lib and writes a
 * manifest describing what each file is meant to prove. Run:
 *
 *   node scripts/make-editor-corpus.mjs
 *
 * Bangla Unicode / Bijoy *text-layer* fixtures are intentionally absent:
 * embedding a real Bengali font needs fontkit (not in this repo), and a naive
 * raster render without text shaping misrenders conjuncts. They are recorded
 * as deferred in the manifest for the E3 feasibility spike.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PDFDocument,
  StandardFonts,
  degrees,
  rgb,
} from "../src/vendor/pdf-lib/pdf-lib.esm.min.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "test-artifacts", "editor-corpus");
mkdirSync(OUT, { recursive: true });

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhQAAAQAAAABJRU5ErkJggg==",
  "base64"
);

const A4 = [595.28, 841.89];
const A3_LANDSCAPE = [1190.55, 841.89];

async function save(doc, name, purpose, hasText) {
  const bytes = await doc.save();
  writeFileSync(join(OUT, name), bytes);
  return {
    file: name,
    purpose,
    pages: doc.getPageCount(),
    hasTextLayer: hasText,
    bytes: bytes.length,
  };
}

async function build() {
  const manifest = [];

  // 01 — simple single-font text, two pages.
  {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (let p = 1; p <= 2; p += 1) {
      const page = doc.addPage(A4);
      page.drawText(`PuthiFlow E0 corpus: simple text page ${p} of 2`, {
        x: 72,
        y: 720,
        size: 18,
        font,
        color: rgb(0.05, 0.15, 0.3),
      });
      page.drawText("Helvetica, one line, one font. Baseline selection fixture.", {
        x: 72,
        y: 690,
        size: 11,
        font,
      });
    }
    manifest.push(await save(doc, "01-simple-text.pdf", "Simple text selection/extraction baseline", true));
  }

  // 02 — multi-line, two-column text runs.
  {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.TimesRoman);
    const page = doc.addPage(A4);
    for (let i = 0; i < 18; i += 1) {
      const y = 760 - i * 22;
      page.drawText(`Left column line ${i + 1}: the quick brown fox jumps.`, { x: 56, y, size: 11, font });
      page.drawText(`Right column line ${i + 1}: jumps over the lazy dog.`, { x: 320, y, size: 11, font });
    }
    manifest.push(await save(doc, "02-multiline-columns.pdf", "Multi-line / multi-column range mapping", true));
  }

  // 03 — rotated text runs (text matrix rotation, page rotation stays 0).
  {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage(A4);
    page.drawText("Horizontal reference line.", { x: 72, y: 700, size: 14, font });
    page.drawText("Vertical text rotated 90 degrees.", {
      x: 140,
      y: 200,
      size: 14,
      font,
      rotate: degrees(90),
    });
    page.drawText("Diagonal text at 45 degrees.", {
      x: 260,
      y: 320,
      size: 14,
      font,
      rotate: degrees(45),
    });
    manifest.push(await save(doc, "03-rotated-text.pdf", "Rotated glyph runs (90/45 deg) coordinate mapping", true));
  }

  // 04 — page-level rotation (text itself unrotated).
  {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage(A4);
    page.setRotation(degrees(90));
    page.drawText("This page is rotated 90 degrees at page level.", { x: 72, y: 720, size: 16, font });
    manifest.push(await save(doc, "04-rotated-page.pdf", "Page /Rotate = 90 handling in viewport transforms", true));
  }

  // 05 — image-only page (scanned-page simulation: no text layer).
  {
    const doc = await PDFDocument.create();
    const image = await doc.embedPng(PNG_1X1);
    const page = doc.addPage(A4);
    page.drawImage(image, { x: 72, y: 400, width: 451, height: 300 });
    manifest.push(await save(doc, "05-images-only.pdf", "No selectable text; OCR must not be invented", false));
  }

  // 06 — mixed text + image + vector rectangle.
  {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const image = await doc.embedPng(PNG_1X1);
    const page = doc.addPage(A4);
    page.drawText("Mixed content fixture", { x: 72, y: 740, size: 20, font });
    page.drawRectangle({ x: 72, y: 560, width: 451, height: 110, color: rgb(0.88, 0.93, 0.98) });
    page.drawImage(image, { x: 72, y: 300, width: 240, height: 160 });
    page.drawText("Caption under the image.", { x: 72, y: 270, size: 11, font });
    manifest.push(await save(doc, "06-mixed.pdf", "Mixed content; edits must not disturb neighbours", true));
  }

  // 07 — blank page.
  {
    const doc = await PDFDocument.create();
    doc.addPage(A4);
    manifest.push(await save(doc, "07-blank.pdf", "Blank page edge case", false));
  }

  // 08 — A3 landscape (non-A4 page geometry).
  {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Courier);
    const page = doc.addPage(A3_LANDSCAPE);
    page.drawText("A3 landscape page geometry fixture.", { x: 72, y: 720, size: 20, font });
    manifest.push(await save(doc, "08-a3-landscape.pdf", "Non-A4 page size in coordinate transforms", true));
  }

  const deferred = [
    {
      file: "09-bangla-unicode.pdf",
      status: "deferred",
      reason:
        "Needs an embedded Bengali font (fontkit absent from repo) for a faithful text layer; naive rasterization misrenders conjuncts (verified with Pillow/Nirmala, no libraqm). E3 spike must evaluate the font-embedding pipeline.",
    },
    {
      file: "10-bijoy-legacy.pdf",
      status: "deferred",
      reason:
        "Legacy Bijoy encoding fixture needs a font-backed encoding map (e.g. SutonnyOMJ) via the same embedding pipeline as above. Deferred with it.",
    },
  ];

  // Reload-verify every generated file before calling the corpus done.
  for (const entry of manifest) {
    const bytes = await import("node:fs").then((fs) => fs.readFileSync(join(OUT, entry.file)));
    const doc = await PDFDocument.load(bytes);
    if (doc.getPageCount() !== entry.pages) throw new Error(`Page count mismatch: ${entry.file}`);
  }

  writeFileSync(join(OUT, "manifest.json"), JSON.stringify({ fixtures: manifest, deferred }, null, 2));
  for (const entry of manifest) {
    console.log(`${entry.file} — ${entry.pages} page(s), ${entry.bytes} bytes, text=${entry.hasTextLayer}`);
  }
  console.log(`Deferred: ${deferred.map((d) => d.file).join(", ")}`);
  console.log(`Corpus written to ${OUT}`);
}

build().catch((err) => {
  console.error("Corpus generation failed:", err);
  process.exit(1);
});
