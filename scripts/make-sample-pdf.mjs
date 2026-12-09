/**
 * Regenerates the bundled sample PDF and the repository test fixture.
 * Deterministic bytes, no dependencies. Run: node scripts/make-sample-pdf.mjs
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { makePdf } = require(join(ROOT, "tests", "helpers", "pdfFixtures.cjs"));

const bytes = makePdf({ pages: 2, label: "PuthiFlow sample document" });

writeFileSync(join(ROOT, "test.pdf"), bytes);
mkdirSync(join(ROOT, "assets", "sample"), { recursive: true });
writeFileSync(join(ROOT, "assets", "sample", "sample.pdf"), bytes);

console.log(`Wrote test.pdf and assets/sample/sample.pdf (${bytes.length} bytes)`);
