/**
 * Real pdf.js verification (ESM-only runner).
 *
 * pdf.js v4 ships as ESM only, and Jest's CJS runtime cannot call native
 * `import()`. This script runs the real library in a plain Node process and
 * prints a JSON report; `tests/pdf-workflow.test.js` executes it and asserts on
 * every check. Nothing is mocked here.
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { makePdf, corruptPdf, emptyPdf, truncatedPdf } = require(
  join(ROOT, "tests", "helpers", "pdfFixtures.cjs")
);

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok: Boolean(ok), detail: String(detail) });
}

const pdfjs = await import(
  pathToFileURL(join(ROOT, "node_modules", "pdfjs-dist", "legacy", "build", "pdf.mjs")).href
);

async function open(bytes) {
  return pdfjs.getDocument({
    data: new Uint8Array(bytes),
    disableWorker: true,
    isEvalSupported: false,
  }).promise;
}

async function textOf(doc, pageNumber) {
  const page = await doc.getPage(pageNumber);
  const content = await page.getTextContent();
  return content.items.map((item) => item.str).join(" ");
}

const tmpDir = mkdtempSync(join(tmpdir(), "puthiflow-pdfverify-"));

try {
  const two = await open(makePdf({ pages: 2, label: "Fixture" }));
  check("2-page document reports numPages=2", two.numPages === 2, two.numPages);
  check(
    "page 1 text is extractable",
    (await textOf(two, 1)).includes("Fixture page 1 of 2"),
    await textOf(two, 1)
  );
  check(
    "page 2 text is extractable",
    (await textOf(two, 2)).includes("Fixture page 2 of 2"),
    await textOf(two, 2)
  );
  await two.destroy();

  const multi = await open(makePdf({ pages: 12, label: "Multi" }));
  check("12-page document reports numPages=12", multi.numPages === 12, multi.numPages);
  let allViewportsValid = true;
  for (let pageNumber = 1; pageNumber <= 12; pageNumber += 1) {
    const page = await multi.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    if (!(viewport.width > 0 && viewport.height > 0)) allViewportsValid = false;
  }
  check("every page yields a usable viewport", allViewportsValid);
  check("last page text is extractable", (await textOf(multi, 12)).includes("Multi page 12 of 12"));
  await multi.destroy();

  const large = await open(makePdf({ pages: 60, label: "Large" }));
  check("60-page document reports numPages=60", large.numPages === 60, large.numPages);
  await large.destroy();
  check("large document destroys without throwing", true);

  const diskPath = join(tmpDir, "from-disk.pdf");
  writeFileSync(diskPath, makePdf({ pages: 3, label: "Disk" }));
  const disk = await open(readFileSync(diskPath));
  check("opens a PDF from a real file path", disk.numPages === 3, disk.numPages);
  await disk.destroy();

  for (const [name, factory] of [
    ["corrupted bytes", corruptPdf],
    ["empty file", emptyPdf],
    ["truncated file", truncatedPdf],
  ]) {
    let rejected = false;
    let message = "";
    try {
      const doc = await open(factory());
      await doc.destroy();
    } catch (err) {
      rejected = true;
      message = err && err.message ? err.message : String(err);
    }
    check(`rejects ${name}`, rejected, message);
  }

  const samplePath = join(ROOT, "assets", "sample", "sample.pdf");
  try {
    const sample = await open(readFileSync(samplePath));
    check("bundled sample PDF is valid", sample.numPages > 0, sample.numPages);
    await sample.destroy();
  } catch (err) {
    check("bundled sample PDF is valid", false, err && err.message ? err.message : String(err));
  }
} catch (err) {
  check("verification run completed", false, err && err.stack ? err.stack : String(err));
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}

process.stdout.write(`${JSON.stringify({ checks, ok: checks.every((c) => c.ok) })}\n`);
process.exit(checks.every((c) => c.ok) ? 0 : 1);
