# Changelog

All notable changes to PuthiFlow will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [1.3.0] - 2026-12-12

### Added
- **Brand assets** — `puthiflow-banner.svg` (1600 × 480 banner) and
  `puthiflow-logo-animated.svg` (glow, light sweep and floating pages). The
  empty state now shows the animated logo with the Bengali tagline.
- **One UI icon set** — a 33-symbol sprite (`#pf-icon-sprite`) in
  `src/index.html` replaces every emoji, every broken glyph and the last inline
  SVG paths in the top bar, toolbar, sidebar, page menu and editor tools.
- **Windows layout pass** — `--z-*` stacking tokens, surface and line tokens
  that were referenced but never declared, wider desktop breakpoints, 12px
  Windows scrollbars, ellipsis on long labels, taller menus that scroll inside
  the window, and a 900 × 640 window floor the layout respects.
- **OCR text layer (M6)** — Forms → OCR rasterises each page in the viewer,
  recognises the text with tesseract.js in the main process
  (`puthiflow:run-ocr`), and lays it back over the pages as invisible text, so
  scanned PDFs become searchable and selectable without changing how they look.
- **Document properties (M7)** — read and write Title, Author, Subject and
  Keywords through `puthiflow:get-metadata` / `puthiflow:set-metadata`.
- **Bengali OCR** — `ben.traineddata.gz` and `eng.traineddata.gz` now ship in
  `assets/ocr/`, and the Forms panel has an OCR language picker (Bengali +
  English by default). OCR reads the bundled files, so it needs no network
  access and works in an offline install.
- **Bengali text layer** — the invisible text that makes an OCR'd page
  searchable is now built in the main process (`src/ocr-text-layer.js`) with
  the bundled `NotoSansBengali-Regular.ttf`, and carries a ToUnicode map so a
  reader extracts real Bengali instead of glyph ids. The layer is written in
  writing order, so a text search finds words like লেখা, where a vowel sign
  sits before its consonant on the page.

### Changed
- **CSS cleanup** — the responsive rules are one ladder that reads widest to
  narrowest, three separate `980px` blocks are now one, and duplicate or dead
  declarations are gone (unused toolbar scrollbar rules, a second `:root`,
  icon sizing that the sprite classes already set). Each selector is declared
  once at base level; only breakpoints override it.

### Fixed
- **CI lint gate** — `src/main.js` no longer carries renderer-only code that
  broke `npm run lint` and failed the workflow.
- **Bengali OCR words are searchable** — the text layer no longer stores the
  shaped glyph order, so a reader extracted লেখা as েলখা and search missed it.
  Bengali runs are now written character by character in writing order; the
  text stays invisible, so the page looks the same.
- **OCR no longer double-layers text** — pages that already have selectable
  text are skipped, so search hits are not counted twice.
- `setKeywords` now receives an array, as pdf-lib requires.
- OCR line boxes are read from tesseract's `{x0,y0,x1,y1}` object form (the
  array form is still accepted).

### Removed
- `puthiflow:batch-combine` / `puthiflow:batch-convert-images` IPC handlers —
  they were renderer code copied into the main process and duplicated the
  renderer's existing combine/import actions.

---

## [1.2.2] - 2026-12-11

### Note
Cut from `9b2fc0aa`. Source is identical to v1.1.0 apart from the version
number. See v1.2.0 for why.

---

## [1.2.1] - 2026-12-11

### Note
Cut from `9b2fc0aa`. Source is identical to v1.1.0 apart from the version
number. See v1.2.0 for why.

---

## [1.2.0] - 2026-12-10

### Note
This tag and the two that follow (v1.2.1, v1.2.2) were cut from `9b2fc0aa`,
the M5 merge, and differ from v1.1.0 only in `package.json` version. The
M6/M7 source (OCR, document properties) was committed to `main` afterwards in
`7578a9b9`, so **these three releases do not contain those features** even
though their version numbers suggest they do. The features ship in v1.3.0.

---

## [1.1.0] - 2026-12-10

### Added
- **Editor mode separation (M4)** — distinct view/editor modes with a
  dedicated editor toolbar.
- **Editor tools** — detect text zones and place editable text overlays,
  on-page image stamps with resize and rotation, sidebar tool panel.
- **Forms and signature (M5)** — detect form fields, fill them, export field
  data to JSON, flatten a form, and place a signature over the page
  (`src/form-fields.js`, `src/pdf-ops.js`).
- **Release automation** — single-run, main-only production release workflow
  producing the NSIS installer, portable ZIP, updater metadata and checksums.

### Security
- Documented which GitHub rulesets this user-owned repository can actually
  enforce.

---

## [1.0.1] - 2026-12-10

### Added
- Text-zone detection and editable text overlays.
- On-page image stamp handles with resize and rotation.
- Editor tools moved to the right sidebar.

### Fixed
- Release workflow: baseline version normalization, resuming tagged releases,
  versioning from the latest tag, explicit confirmation of protected refs,
  safe refresh of untagged branches after `main` advances.

---

## [1.0.0] - 2026-12-09

### 🎉 Initial Release

#### Added
- **Secure Electron IPC Architecture** — ContextBridge API with `contextIsolation: true` and `nodeIntegration: false`
- **PDF Viewing** — Render PDF documents using pdfjs-dist v4
- **Zoom Controls** — Zoom in/out (0.5x to 3.0x), fit to width
- **Page Rotation** — Rotate left/right in 90° increments
- **Download/Print** — Save rendered pages or print documents
- **PuthiFlow Branding** — Navy/Blue/Orange brand palette, Bengali-inspired design
- **Modern UI** — Sidebar navigation, top app bar, status bar, viewer toolbar overlay
- **Windows Installer** — NSIS installer with desktop & start menu shortcuts
- **Windows Portable** — electron-packager portable build
- **ESLint Configuration** — Code style enforcement
- **Jest Test Suites** — Renderer, main process, and PDF viewer tests
- **Test PDF** — Sample document for validation

#### Security
- Context isolation enabled
- Node.js integration disabled in renderer
- IPC channel input validation
- File dialog handled in main process only

#### Files Changed (36 files)
- `src/main.js` — Electron main process with IPC handler
- `src/preload.js` — Secure contextBridge API
- `src/renderer.js` — Renderer entry point
- `src/index.html` — Main UI with branding
- `src/components/PdfViewer.js` — PDF viewer component
- `src/components/Toolbar.js` — Toolbar component
- `assets/brand/puthiflow-mark.svg` — Brand mark icon
- `assets/brand/puthiflow-logo.svg` — Brand logo
- `assets/brand/puthiflow.ico` — Windows application icon
- `assets/brand/icon-pngs/` — PNG icons (16–256px)
- `assets/brand/BRAND_GUIDELINES.md` — Brand specifications
- `tests/` — Jest test suites
- `package.json` — Project configuration
- `.eslintrc.json` — ESLint configuration
- `jest.config.js` — Jest configuration
- `forge.config.js` — Electron Forge config
- `PuthiFlow-Installer.nsi` — NSIS installer script
