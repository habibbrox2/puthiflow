/**
 * Deterministic PDF fixture generator (no external dependencies).
 *
 * Produces structurally valid, uncompressed PDF 1.4 documents using only
 * Helvetica + ASCII text, so the same bytes are produced on every machine.
 * Used by both the Jest suites and the Electron E2E smoke test.
 */

/**
 * @param {object} [options]
 * @param {number} [options.pages]
 * @param {string} [options.label] ASCII text drawn on each page.
 * @returns {Buffer}
 */
function makePdf({ pages = 2, label = "PuthiFlow test" } = {}) {
  if (!Number.isInteger(pages) || pages < 1) throw new Error("pages must be >= 1");
  const count = pages;
  const objects = [];
  const firstPageObj = 3; // 1 = catalog, 2 = pages tree
  const fontObj = firstPageObj + count * 2;

  const kids = [];
  for (let i = 0; i < count; i += 1) kids.push(`${firstPageObj + i * 2} 0 R`);

  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  objects.push(`<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${count} >>`);

  for (let i = 0; i < count; i += 1) {
    objects.push(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] " +
        `/Resources << /Font << /F1 ${fontObj} 0 R >> >> ` +
        `/Contents ${firstPageObj + i * 2 + 1} 0 R >>`
    );
    const text = `${label} page ${i + 1} of ${count}`;
    const stream = `BT /F1 24 Tf 72 720 Td (${text}) Tj ET`;
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }

  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");

  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((body, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`;
  pdf += `startxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, "latin1");
}

/** Not a PDF at all. */
function corruptPdf() {
  return Buffer.from("this is not a valid pdf document\n", "utf8");
}

/** Zero bytes. */
function emptyPdf() {
  return Buffer.alloc(0);
}

/** Truncated but with a valid header. */
function truncatedPdf() {
  return Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog ", "latin1");
}

module.exports = { makePdf, corruptPdf, emptyPdf, truncatedPdf };
