/**
 * Self-check for the Bengali OCR text layer.
 *
 * Writes an invisible text layer over a fixture page with the real
 * `addOcrTextLayer`, reads the text back with the real pdf.js, and reports
 * whether every Bengali word comes back as it is written. A word that fails
 * here means search and copy would miss it in the app.
 *
 * Run it with `npm run verify:ocr`.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { addOcrTextLayer } = require(join(ROOT, "src", "ocr-text-layer.js"));
const { makePdf } = require(join(ROOT, "tests", "helpers", "pdfFixtures.cjs"));

const FONT_PATH = join(ROOT, "assets", "fonts", "NotoSansBengali-Regular.ttf");
const LINE = "বাংলা লেখা পড়া যায়";
const WORDS = ["বাংলা", "লেখা", "পড়া", "যায়"];

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok: Boolean(ok), detail: String(detail) });
}

const pdfjs = await import(
  pathToFileURL(join(ROOT, "node_modules", "pdfjs-dist", "legacy", "build", "pdf.mjs")).href
);

const tmpDir = mkdtempSync(join(tmpdir(), "puthiflow-ocrcheck-"));

try {
  const source = makePdf({ pages: 1, label: "OCR layer check" });
  const runs = [{ page: 0, x: 72, y: 650, size: 18, width: 260, text: LINE }];

  const withLayer = await addOcrTextLayer(source, runs, { fontPath: FONT_PATH });
  check("text layer is written", withLayer && withLayer.length > source.length, withLayer.length);

  const doc = await pdfjs.getDocument({
    data: new Uint8Array(withLayer),
    disableWorker: true,
    isEvalSupported: false,
    // The fixture's Helvetica needs the standard font files to read its text.
    standardFontDataUrl: join(ROOT, "node_modules", "pdfjs-dist", "standard_fonts") + "/",
  }).promise;
  const page = await doc.getPage(1);
  const content = await page.getTextContent();
  const text = content.items
    .map((item) => item.str)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  await doc.destroy();

  check("page keeps its original text", text.includes("OCR layer check"));
  check("Bengali line is readable", text.includes(LINE), text);
  for (const word of WORDS) {
    check(`word is searchable: ${word}`, text.includes(word), text);
  }
} catch (err) {
  check("check run completed", false, err && err.stack ? err.stack : String(err));
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}

const failed = checks.filter((item) => !item.ok);
process.stdout.write("OCR text layer check\n");
for (const item of checks) {
  process.stdout.write(`  ${item.ok ? "OK  " : "FAIL"}  ${item.name}\n`);
  if (!item.ok && item.detail) process.stdout.write(`        ${item.detail}\n`);
}
process.stdout.write(
  `${checks.length - failed.length}/${checks.length} checks passed\n`
);
process.exit(failed.length ? 1 : 0);
