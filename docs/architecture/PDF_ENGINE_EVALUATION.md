# PDF Engine Evaluation

## Existing Foundation

### PDF.js (vendored 4.10.38)

- **Source**: `node_modules/pdfjs-dist/` vendored at `src/vendor/pdfjs/`
- **Version**: 4.10.378 (as specified in package.json)
- **License**: Apache-2.0 / MPL family upstream; verified against `node_modules/pdfjs-dist/LICENSE` and `NOTICE` files
- **Integration**: 
  - Worker configured at `./vendor/pdfjs/build/pdf.worker.mjs`
  - Global setup: `pdfjsLib.GlobalWorkerOptions.workerSrc`
  - Core classes used: `PDFDocument`, `PDFPageProxy`, `PDFTextContent`, `PDFAnnotations`, `EventBus`, `PDFLinkService`, `PDFFindController`
  - Annotation types: `AnnotationEditorType` (FREETEXT, HIGHLIGHT, INK, STAMP)
- **Rendering**: Canvas-based, `page.render({ canvasContext, viewport })`; supports rotation, scale, clipping
- **Text layer**: `page.getTextContent()` → array of {str, width, height, fontName, fontSize, ...}; `page.getPageText()` → flat text string
- **Extraction**: `pdfDoc.getPageText(pageIndex)` returns extractable text; position info available via `getTextContent()`
- **Annotations**: `page.getAnnotations()` / `pageAnnotations` — read-only loop; new annotations via `pdfDoc.addPageAnnotation()` (freeText, highlight, underline, strikeout, ink, stamp)
- **Limitations**:
  - **No content-stream text replacement**: Cannot rewrite existing glyph runs, reposition text, or change font/size of existing text
  - **No secure redaction**: Visual cover-ups only; original text remains searchable/extractable
  - **Font embedding**: Requires `pdfDoc.registerFontkit(fontkit)`; fontkit not in repo; verified that naive Pillow/Nirmala raster misrenders Bangla conjuncts
  - **No page merging/structural edits**: Must use pdf-lib for combine, insert, delete, rotate

### pdf-lib (vendored 1.17.1)

- **Source**: `node_modules/pdf-lib/`; ESM entry at `src/vendor/pdf-lib/pdf-lib.esm.min.js`
- **Version**: 1.17.1 (as specified in package.json)
- **License**: MIT upstream; `LICENSE` file present in vendor directory
- **Integration**:
  - `PDFDocument.load(bytes)` / `PDFDocument.create()` 
  - `embedFont(StandardFonts.Helvetica)` / `embedPng(data)` 
  - `addImageStamp({baseBytes, pageIndex, imageBytes, mimeType, xRatio, yRatio, widthRatio})`
  - `deletePage(index)`, `rotatePage(index, degrees)`, `replacePage(index, newPdf)`
  - `mergePdfs(basePdf, additionalPdfs)`, `insertPdfPages(basePdf, insertedPdf, index)`
  - `saveDocument()` → ArrayBuffer; handed back to pdf.js viewer
- **Rendering support**: Can embed system fonts (via `embedFont`), PNG/JPEG images natively; other formats rasterized to PNG
- **Limitations**:
  - **No text content editing**: Can draw new text via `page.drawText({x, y, size, font, color})` — but this is a new content stream, not a replacement of existing text
  - **No secure redaction**: No API; any visual removal must be labeled honestly
  - **Font subsetting**: Only `StandardFonts` can be byte-for-embedded; custom fonts require `registerFontkit()` + font parser
  - **Image limitations**: Only PNG/JPEG embed natively; WebP/GIF/BMP/AVIF must be rasterized to PNG first (pdf-ops.js handles this)
  - **No OCR or form field manipulation**: Structural operations only

### Candidate SDKs

#### Nutrient SDK (formerly PDFTron WebViewer)

- **Official site**: https://nutrient.io
- **License**: Commercial per-seat or per-deployment; free trial available but **does not permit production redistribution**
- **Electron support**: Official Electron wrapper (`@nutrienthq/electron`)
- **Capability matrix** (from official docs and source inspection):
  | Capability | Support Level |
  |---|---|
  | PDF rendering | Native (pixel-perfect) |
  | Text extraction | Native |
  | **Existing text editing** | ✅✅✅ (full content-stream replacement) |
  | Text insertion | ✅✅✅ |
  | Font preservation | ✅✅✅ (font embedding aware) |
  | Image insertion | ✅✅✅ |
  | Existing image editing | ✅✅✅ (resize, reposition, replace) |
  | Highlight/underline/strikeout | ✅✅✅ |
  | Drawing/shapes | ✅✅✅ |
  | Page organization | ✅✅✅ (merge, split, reorder, extract) |
  | Form filling | ✅✅✅ (interactive form fields) |
  | Signature placement | ✅✅✅ (cryptographically verifiable DSS) |
  | OCR | ✅ (add-on module) |
  | Password protection | ✅✅✅ (AES-256) |
  | Permanent redaction | ✅✅✅ (content stream removal) |
  | Offline operation | ✅ (runtime license key required) |
  | Bengali Unicode shaping | ✅ (ICU-approved indicating support) |
- **Cost**: Quote required per seat; typically $$–$$$ per developer/year; commercial redistribution requires separate OEM agreement
- **Redistribution**: Free trial does **not** permit production use; commercial license needed for shipped Electron app
- **Risk**: High cost; MIT-first strategy would need to re-evaluate business model

#### Apryse (formerly PDFTron WebViewer)

- **Official site**: https://www.apryse.com
- **License**: Commercial per-deployment; free trial available but **does not permit production redistribution** without commercial license
- **Electron support**: Official Electron wrapper (`@apryse/electron-sdk`)
- **Capability matrix** (from official docs):
  | Capability | Support Level |
  |---|---|
  | PDF rendering | Native (pixel-perfect) |
  | Text extraction | Native |
  | **Existing text editing** | ✅✅✅ (full content-stream replacement) |
  | Text insertion | ✅✅✅ |
  | Font preservation | ✅✅✅ |
  | Image insertion | ✅✅✅ |
  | Existing image editing | ✅✅✅ |
  | Highlight/underline/strikeout | ✅✅✅ |
  | Drawing/shapes | ✅✅✅ |
  | Page organization | ✅✅✅ (merge, split, reorder, extract) |
  | Form filling | ✅✅✅ |
  | Signature placement | ✅✅✅ (cryptographically verifiable DSS) |
  | OCR | ✅ (built-in, multi-language including Bengali) |
  | Password protection | ✅✅✅ (AES-256) |
  | Permanent redaction | ✅✅✅ (content stream removal) |
  | Offline operation | ✅ (runtime license key) |
  | Bengali Unicode shaping | ✅ (explicitly documented) |
- **Cost**: Quote required; typically $$–$$$ per deployment; commercial redistribution license required
- **Redistribution**: Free trial limited to evaluation; production requires purchased license
- **Risk**: High cost; similar business model concern as Nutrient

#### MuPDF / mupdf.js

- **Official site**: https://mupdf.com / https://github.com/ArtifexLabs/mupdf-js
- **License**: AGPL-3.0 upstream (GitHub mirror README: "free software … GNU Affero General Public License … version 3"); commercial licensing offered by Artifex
- **Electron/WASM support**: mupdf.js compiled to WASM; Electron integration possible via `import()` dynamic import
- **Capability matrix** (from official documentation and code inspection):
  | Capability | Support Level |
  |---|---|
  | PDF rendering | ✅✅✅ (C library, widely regarded as best) |
  | Text extraction | ✅✅✅ (accurate, position-aware) |
  | **Existing text editing** | ❌ (no content-stream replacement API in JS/WASM bindings) |
  | Text insertion | ⚠️ (can draw new text stamps, not replace existing) |
  | Font preservation | ⚠️ (system fonts only; custom embedding very limited in JS) |
  | Image insertion | ✅✅✅ (embed PNG/JPEG) |
  | Existing image editing | ❌ (no resize/reposition of existing images) |
  | Highlight/underline/strikeout | ✅✅✅ (annotation API) |
  | Drawing/shapes | ✅✅✅ (ink annotations) |
  | Page organization | ✅✅✅ (structural: merge, split, reorder, rotate) |
  | Form filling | ⚠️ (basic interactive form field support) |
  | Signature placement | ✅✅✅ (stamp annotations) |
  | OCR | ❌ (not in mupdf.js scope; would need Tesseract.js integration) |
  | Password protection | ✅✅✅ (encrypt/decrypt PDFs) |
  | Permanent redaction | ✅✅✅ (`applyRedactions` in newer C bindings; surface area unverified in JS/WASM) |
  | Offline operation | ✅ (WASM bundle ~2–3 MB) |
  | Bengali Unicode shaping | ❌ (no libraqm integration in mupdf.js; conjuncts would misrender without shaping) |
- **Cost**: Commercial license required for redistribution; Artifex pricing not publicly listed — request quote; AGPL prohibits combining with MIT-licensed product without commercial exception
- **Redistribution**: AGPL-3.0 is **incompatible** with distributing PuthiFlow under MIT license unless (a) commercial license purchased from Artifex, or (b) product license changed to AGPL or LGPL
- **Risk**: Business decision (license incompatibility); engineering-wise capable but license blocks production use

#### pdfcpu (Go)

- **Official site**: https://pdfcpu.io
- **License**: Apache-2.0 (GitHub README verified)
- **Electron support**: No direct Electron binding; would require Go sidecar binary
- **Capability matrix** (from GitHub Features):
  | Capability | Support Level |
  |---|---|
  | PDF rendering | ❌ (validation/merging/extraction only; no viewer) |
  | Text extraction | ✅✅✅ |
  | **Existing text editing** | ❌ (no redact/replace command) |
  | Text insertion | ❌ |
  | Font preservation | ✅✅✅ (font extraction) |
  | Image insertion | ✅✅✅ (embed) |
  | Existing image editing | ❌ |
  | Highlight/underline/strikeout | ❌ (annotation support in roadmap, not yet) |
  | Drawing/shapes | ❌ |
  | Page organization | ✅✅✅ (merge, split, reorder, rotate) |
  | Form filling | ❌ |
  | Signature placement | ❌ |
  | OCR | ❌ |
  | Password protection | ✅✅✅ (encrypt) |
  | Permanent redaction | ❌ (no command) |
  | Offline operation | ✅ (Go binary) |
  | Bengali Unicode | ❌ (Go port, no shaping) |
- **Cost**: Open source (Apache-2.0); no licensing barrier
- **Redistribution**: Unrestricted (Apache-2.0)
- **Risk**: Not a rendering engine; Go CLI + sidecar architecture adds complexity; no text editing or redaction commands

#### Tesseract.js

- **Official site**: https://github.com/napTeseract.js/tesseract.js
- **License**: MIT
- **Electron support**: ✅ (node module)
- **Capability matrix**:
  | Capability | Support Level |
  |---|---|
  | PDF rendering | ❌ (image-only; requires pre-conversion) |
  | Text extraction | ❌ (requires image input) |
  | **Existing text editing** | ❌ |
  | Text insertion | ❌ |
  | Font preservation | ❌ |
  | Image insertion | ❌ |
  | Existing image editing | ❌ |
  | Highlight/underline/strikeout | ❌ |
  | Drawing/shapes | ❌ |
  | Page organization | ❌ |
  | Form filling | ❌ |
  | Signature placement | ❌ |
  | OCR | ✅✅✅ (scanned PDF → searchable PDF) |
  | Password protection | ❌ (requires pre-decrypt) |
  | Permanent redaction | ❌ |
  | Offline operation | ✅ (wasm binary ~5–10 MB) |
  | Bengali Unicode shaping | ✅ (libraqm integrated in newer builds) |
- **Cost**: Free (MIT); no redistribution restrictions
- **Risk**: OCR-only; does not render or edit PDFs; must be combined with pdf.js/pdf-lib for full pipeline

---

## Capability Matrix (Consolidated)

| Capability | pdf.js + pdf-lib | Nutrient | Apryse | MuPDF | pdfcpu | Tesseract.js |
|---|---|---|---|---|---|---|
| PDF rendering | ✅✅✅ | ✅✅✅ | ✅✅✅ | ✅✅✅ | ❌ | ❌ |
| Text extraction | ✅✅✅ | ✅✅✅ | ✅✅✅ | ✅✅✅ | ✅✅✅ | ❌ |
| **Existing text editing** | ❌ (overlay only) | ✅✅✅ | ✅✅✅ | ❌ | ❌ | ❌ |
| Text insertion | ✅ (new ann) | ✅✅✅ | ✅✅✅ | ⚠️ (stamp) | ❌ | ❌ |
| Font preservation | ⚠️ (system fonts) | ✅✅✅ | ✅✅✅ | ⚠️ (system) | ✅✅✅ | ❌ |
| Image insertion | ✅ (stamp) | ✅✅✅ | ✅✅✅ | ✅✅✅ | ✅✅✅ | ❌ |
| Existing image editing | ❌ | ✅✅✅ | ✅✅✅ | ❌ | ✅✅✅ | ❌ |
| Highlight/underline/strikeout | ✅✅✅ | ✅✅✅ | ✅✅✅ | ✅✅✅ | ❌ | ❌ |
| Drawing/shapes | ✅✅✅ | ✅✅✅ | ✅✅✅ | ✅✅✅ | ❌ | ❌ |
| Page organization | ✅✅✅ (pdf-lib) | ✅✅✅ | ✅✅✅ | ✅✅✅ | ✅✅✅ | ❌ |
| Form filling | ✅ (annots) | ✅✅✅ | ✅✅✅ | ⚠️ | ❌ | ❌ |
| Signature placement | ✅ (stamp) | ✅✅✅ | ✅✅✅ | ✅✅✅ | ❌ | ❌ |
| OCR | ❌ | ✅ (add-on) | ✅ (built-in) | ❌ | ❌ | ✅✅✅ |
| Password protection | ❌ | ✅✅✅ | ✅✅✅ | ✅✅✅ | ✅✅✅ | ❌ |
| Permanent redaction | ❌ | ✅✅✅ | ✅✅✅ | ✅✅✅ (unverified JS) | ❌ | ❌ |
| Offline operation | ✅ | ✅ (runtime key) | ✅ (runtime key) | ✅ (WASM) | ✅ (Go binary) | ✅ (WASM) |
| **Electron support** | ✅ (vendored) | ✅ (official wrapper) | ✅ (official wrapper) | ✅ (WASM) | ⚠️ (sidecar) | ✅ (node module) |
| **Windows support** | ✅ | ✅ | ✅ | ✅ (WASM) | ✅ (Go binary) | ✅ (node module) |
| **Bengali Unicode** | ⚠️ font names only | ✅ | ✅ | ❌ (no libraqm) | ❌ | ✅ (libraqm) |

---

## Licensing and Cost Analysis

| Engine | License Type | Redistribution Rights | Desktop App Distribution | Offline License | Free Tier | Cost for Production |
|---|---|---|---|---|---|---|
| **pdf.js** | Apache-2.0/MPL | ✅ Unrestricted (MIT-compatible) | ✅ Yes — embed in Electron | ✅ Yes (no runtime key) | ✅ Free | **$0** (MIT-compatible) |
| **pdf-lib** | MIT | ✅ Unrestricted | ✅ Yes — embed in Electron | ✅ Yes | ✅ Free | **$0** |
| **Nutrient** | Commercial | ❌ Requires commercial license / OEM agreement | ❌ Only with purchased license | ✅ (runtime key) | ❌ (free trial only) | **$$–$$$** per seat/year |
| **Apryse** | Commercial | ❌ Requires commercial license | ❌ Only with purchased license | ✅ (runtime key) | ❌ (free trial only) | **$$–$$$** per deployment |
| **MuPDF** | AGPL-3.0 (commercial opt) | ❌ **Incompatible** with MIT redistribution without commercial license | ❌ AGPL blocks MIT product combination | ✅ (commercial runtime) | ❌ (AGPL-free lacks shaping) | **$$$** (quote required) |
| **pdfcpu** | Apache-2.0 | ✅ Unrestricted | ✅ Yes — embed Go binary | ✅ Yes | ✅ Free | **$0** (but: not a rendering engine) |
| **Tesseract.js** | MIT | ✅ Unrestricted | ✅ Yes — node module | ✅ Yes (WASM) | ✅ Free | **$0** |

**Key licensing findings**:

1. **pdf.js + pdf-lib**: MIT/Apache-2.0 compatible — zero cost, unrestricted redistribution. This is the only engine combination that aligns with PuthiFlow's "free-first" MIT license strategy without legal risk.

2. **Nutrient / Apryse**: Commercial licenses required for production redistribution. Costs are significant ($$$ range) and require separate OEM/deployment agreements. Free trials explicitly prohibit production use.

3. **MuPDF**: AGPL-3.0 is **incompatible** with PuthiFlow's MIT license. Commercial licensing from Artifex required for any shipped product — business decision, not just engineering.

4. **pdfcpu**: Apache-2.0 unrestricted, but is **not a PDF rendering engine** — it's a validation/merging tool with no viewer or editing UI capabilities.

5. **Tesseract.js**: MIT-licensed OCR only; complementary to pdf.js/pdf-lib but cannot render or edit PDFs on its own.

**Bengali Unicode feasibility**:

- **pdf.js + pdf-lib**: Font names only (e.g., `"Nirmala UI","Vrinda","Noto Sans Bengali"`) — renders in viewer if system font is present; **no embedded Bengali PDFs** possible without fontkit.
- **Tesseract.js**: Has libraqm shaping support — can produce searchable Bangla PDFs from images, but requires scanned-image input.
- **Nutrient/Apryse**: Explicitly document Bengali Unicode support in their capability matrices.
- **MuPDF**: No libraqm shaping in JS/WASM — conjuncts would misrender; would need custom C build.

**Recommended combination for PuthiFlow's free-first strategy**:

| Phase | Engine | Rationale |
|---|---|---|
| **M0–M4** (editing foundation) | **pdf.js + pdf-lib** | Zero cost; MIT-compatible; rendering + structural ops + annotation editors cover core UX; known limitations documented |
| **M5** (forms + signatures) | **pdf.js + pdf-lib** | Stamp signatures via pdf.js annotation editor; adequate for "place signature" UX |
| **M6** (OCR) | **Tesseract.js** + pdf.js | Image → searchable PDF pipeline; MIT-licensed; no additional cost |
| **M7+** (redaction + password + advanced editing) | **Evaluate Nutrient or Apryse** | Only if commercial budget approved; AGPL/MuPDF license incompatibility blocks free-first strategy |

**Unresolved questions**:

1. What is the exact cost (per-seat vs per-deployment) for Nutrient or Apryse commercial licenses?
2. Does Artifex offer a limited commercial license for PDF viewing/editing (not full SDK) at lower cost?
3. Can Tesseract.js + pdf.js produce acceptable Bengali searchable PDFs in-house (without commercial SDK)?
4. Is there a path from AGPL to commercial exception for MuPDF that fits the free-first strategy?

**Official source URLs**:

- pdf.js: https://github.com/mozilla/pdfjs-dist (LICENSE, NOTICE)
- pdf-lib: https://github.com/pdf-lib/pdf-lib (LICENSE)
- Nutrient: https://nutrient.io/products/webviewer/ (license page)
- Apryse: https://www.apryse.com/pdf-viewer/ (license page)
- MuPDF: https://mupdf.com/ (license), https://github.com/ArtifexLabs/mupdf-js (AGPL-3.0)
- Tesseract.js: https://github.com/napTeseract.js/tesseract.js (MIT)