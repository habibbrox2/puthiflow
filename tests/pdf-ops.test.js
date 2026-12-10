/** @jest-environment node */
/**
 * Structural PDF operations (combine, insert/delete/replace pages, rotate,
 * image stamps).
 *
 * pdf-lib and src/pdf-ops.js are real ES modules, so the work runs in a plain
 * Node child process (scripts/pdf-ops-verify.mjs) and every check is asserted
 * here. Nothing is mocked: these are real PDFs produced by the fixture
 * generator and parsed back by pdf-lib.
 */
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SCRIPT = path.join(ROOT, "scripts", "pdf-ops-verify.mjs");

/** @type {{checks: Array<{name: string, ok: boolean, detail: string}>}} */
let report;

beforeAll(() => {
  let stdout;
  try {
    stdout = execFileSync(process.execPath, [SCRIPT], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    const stderr = err.stderr ? String(err.stderr) : "";
    throw new Error(`pdf-ops runner failed:\n${stderr || err.message}`);
  }
  report = JSON.parse(stdout.trim().split("\n").filter(Boolean).at(-1));
}, 120000);

describe("structural operations (real pdf-lib runner)", () => {
  test("every check passed", () => {
    const failures = report.checks.filter((check) => !check.ok);
    expect(failures.map((failure) => `${failure.name}: ${failure.detail}`)).toEqual([]);
  });

  test("covers combine, insert, delete, replace and rotate", () => {
    const names = report.checks.map((check) => check.name).join("\n");
    expect(names).toMatch(/mergePdfs appends every page/);
    expect(names).toMatch(/insertPdfPages inserts at the start/);
    expect(names).toMatch(/deletePage removes exactly one page/);
    expect(names).toMatch(/replacePage swaps in the new page size/);
    expect(names).toMatch(/rotatePage rotates the requested page/);
  });

  test("covers image stamps and their guard rails", () => {
    const names = report.checks.map((check) => check.name).join("\n");
    expect(names).toMatch(/addImageStamp embeds a real image XObject/);
    expect(names).toMatch(/addImageStamp keeps the page count/);
    expect(names).toMatch(/addImageStamp rejects out-of-range pages/);
  });

  test("verifies the painted stamp geometry across rotations", () => {
    const names = report.checks.map((check) => check.name).join("\n");
    for (const rotation of [0, 90, 180, 270]) {
      expect(names).toMatch(
        new RegExp(`addImageStamp rotation ${rotation} centres the stamp`)
      );
      expect(names).toMatch(
        new RegExp(`addImageStamp rotation ${rotation} keeps the requested size`)
      );
    }
    expect(names).toMatch(/derives a square stamp's height from its aspect ratio/);
  });

  test("converts images into one PDF page per image", () => {
    const names = report.checks.map((check) => check.name).join("\n");
    expect(names).toMatch(/imagesToPdf makes one page per image/);
    expect(names).toMatch(/imagesToPdf keeps portrait images portrait/);
    expect(names).toMatch(/imagesToPdf gives a landscape image a landscape page/);
    expect(names).toMatch(/imagesToPdf embeds the actual image data/);
  });

  test("guards image conversion limits and bad data", () => {
    const names = report.checks.map((check) => check.name).join("\n");
    expect(names).toMatch(/imagesToPdf rejects an empty selection/);
    expect(names).toMatch(/imagesToPdf caps a single conversion batch/);
    expect(names).toMatch(/imagesToPdf rejects empty image data/);
    expect(names).toMatch(/imagesToPdf refuses bytes that were not normalised/);
    expect(names).toMatch(/imagesToPdf rejects corrupt image bytes/);
  });

  test("refuses to destroy the last page", () => {
    const names = report.checks.map((check) => check.name).join("\n");
    expect(names).toMatch(/deletePage refuses to delete the only page/);
  });

  test("detects, exports and flattens interactive form fields", () => {
    const names = report.checks.map((check) => check.name).join("\n");
    expect(names).toMatch(/readFormFields finds every field/);
    expect(names).toMatch(/readFormFields classifies field types/);
    expect(names).toMatch(/readFormFields reads pre-filled values/);
    expect(names).toMatch(/readFormFields maps fields to their pages/);
    expect(names).toMatch(/readFormFields exports name\/value pairs/);
    expect(names).toMatch(/readFormFields reports no fields for a plain PDF/);
    expect(names).toMatch(/flattenForm removes every interactive field/);
    expect(names).toMatch(/flattenForm paints the field values into the page/);
    expect(names).toMatch(/flattenForm rejects a PDF without form fields/);
  });
});

describe("vendored pdf-lib bundle", () => {
  test("ships locally (no CDN dependency)", () => {
    const bundle = path.join(ROOT, "src", "vendor", "pdf-lib", "pdf-lib.esm.min.js");
    expect(fs.existsSync(bundle)).toBe(true);
    expect(fs.statSync(bundle).size).toBeGreaterThan(100 * 1024);
  });

  test("operations module only imports the local bundle", () => {
    const source = fs.readFileSync(path.join(ROOT, "src", "pdf-ops.js"), "utf8");
    expect(source).toMatch(/from "\.\/vendor\/pdf-lib\/pdf-lib\.esm\.min\.js"/);
    expect(source).not.toMatch(/from\s+["']https?:/);
  });
});
