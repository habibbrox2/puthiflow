/** @jest-environment node */
/**
 * PDF workflow regression tests.
 *
 * pdf.js v4 is ESM-only and Jest's CJS runtime cannot call native `import()`,
 * so the real pdf.js work runs in a plain Node child process
 * (scripts/pdf-verify.mjs). Every check is asserted here, with the child's
 * stderr surfaced on failure. No pdf.js mock is used.
 */
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SCRIPT = path.join(ROOT, "scripts", "pdf-verify.mjs");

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
    throw new Error(`pdf-verify runner failed:\n${stderr || err.message}`);
  }
  report = JSON.parse(stdout.trim().split("\n").filter(Boolean).at(-1));
}, 120000);

describe("real pdf.js behaviour (child-process runner)", () => {
  test("every check passed", () => {
    const failures = report.checks.filter((check) => !check.ok);
    expect(failures.map((f) => `${f.name}: ${f.detail}`)).toEqual([]);
  });

  test("covers loading, multi-page, large documents and error cases", () => {
    const names = report.checks.map((check) => check.name).join("\n");
    expect(names).toMatch(/2-page document/);
    expect(names).toMatch(/12-page document/);
    expect(names).toMatch(/60-page document/);
    expect(names).toMatch(/rejects corrupted bytes/);
    expect(names).toMatch(/rejects empty file/);
    expect(names).toMatch(/rejects truncated file/);
  });
});

describe("worker and asset configuration", () => {
  test("ships a local pdf.js worker and bundle (offline-safe)", () => {
    const worker = path.join(ROOT, "src", "vendor", "pdfjs", "build", "pdf.worker.mjs");
    const bundle = path.join(ROOT, "src", "vendor", "pdfjs", "build", "pdf.mjs");
    expect(fs.existsSync(worker)).toBe(true);
    expect(fs.existsSync(bundle)).toBe(true);
    expect(fs.statSync(worker).size).toBeGreaterThan(100 * 1024);
  });

  test("renderer points pdf.js at the local worker, never a CDN", () => {
    const renderer = fs.readFileSync(path.join(ROOT, "src", "renderer.js"), "utf8");
    expect(renderer).toMatch(
      /GlobalWorkerOptions\.workerSrc\s*=\s*"\.\/vendor\/pdfjs\/build\/pdf\.worker\.mjs"/
    );
    expect(renderer).not.toMatch(/https?:\/\/[^"']*pdf\.worker/);
  });

  test("the app HTML declares a Content-Security-Policy", () => {
    const html = fs.readFileSync(path.join(ROOT, "src", "index.html"), "utf8");
    expect(html).toMatch(/http-equiv="Content-Security-Policy"/);
    expect(html).not.toMatch(/script-src[^;]*unsafe-eval/);
  });
});

describe("fixture generator", () => {
  test("is deterministic", () => {
    const { makePdf } = require("./helpers/pdfFixtures.cjs");
    expect(makePdf({ pages: 2 }).equals(makePdf({ pages: 2 }))).toBe(true);
  });

  test("emits structurally valid PDF markers", () => {
    const { makePdf } = require("./helpers/pdfFixtures.cjs");
    const pdf = makePdf({ pages: 3 }).toString("latin1");
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf).toMatch(/\/Count 3/);
    expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
  });
});
