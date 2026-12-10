# PuthiFlow PDF Roadmap

## Milestone Structure

### M0 — Architecture Audit and Engine Selection
**Scope**: Comprehensive audit of existing architecture, PDF engine evaluation, licensing comparison, and proof-of-concept plan.

**Deliverables**:
- `docs/architecture/PUTHIFLOW_PDF_ARCHITECTURE.md` — existing + target architecture (completed)
- `docs/architecture/PDF_ENGINE_EVALUATION.md` — engine capability matrix and licensing (completed)
- PoC test plan (see §7) — 13 PASS/FAIL criteria for engine validation

**Dependencies**: None

**Expected risks**: Engineering team accustomed to pdf.js limits; licensing edge cases for future commercialization

**Files/modules affected**: All existing source (`src/main.js`, `src/renderer.js`, `src/ipc-security.js`, `src/pdf-ops.js`); new docs

**Testing requirements**: PoC test execution (13 criteria); existing 238 Jest tests must remain green

**Acceptance criteria**:
- Architecture doc reviewed and approved
- Engine evaluation documented with licensing findings
- PoC test plan approved; PoC execution shows which engines pass which criteria
- Recommendation recorded: pdf.js + pdf-lib for M0-M4

**Estimated complexity**: Medium (audit + documentation; no code changes)

**Exit conditions**: All four Phase 5 docs created; engineering sign-off on engine selection

---

### M1 — View/Editor Mode Foundation
**Scope**: Mode controller, shared document state, view toolbar, editor toolbar, dirty-state management.

**Deliverables**:
- Mode controller module (`src/mode-controller.js` or equivalent) — toggles between `"view"` and `"editor"` mode
- Shared document model (TypeScript concept — see architecture doc; no code changes in this audit)
- View toolbar: unchanged from current (nav, zoom, search, thumbnails, bookmarks, print)
- Editor toolbar: new set of tools (text, draw, highlight, stamp, image, organize) revealed on mode switch
- Dirty-state management: `markDirty(true/false)` already exists; extend with mode-aware prompts
- Mode switch preservation: current page, zoom, scroll position documented in shared state

**Dependencies**: M0 engine selection; existing UI infrastructure

**Files/modules affected**: `src/renderer.js` (add mode controller logic); new `src/mode-controller.js`; `src/branding.js` (theme aware of mode)

**Expected risks**: Mode switch must not lose unsaved changes; toolbar state must persist across switches

**Testing requirements**: 
- Unit tests for mode controller (mode toggle, state preservation)
- Integration: view↔editor switch with dirty prompt
- Existing 238 tests must remain green

**Acceptance criteria**:
- Mode controller toggles view↔editor without data loss
- Toolbar visibility correct for each mode
- Dirty-state prompt appears on exit from editor mode with unsaved changes
- Zoom/page position preserved across switch

**Estimated complexity**: Medium (new module + renderer integration)

**Exit conditions**: Mode controller functional; unit + integration tests passing; dirty-state flow verified

---

### M2 — Annotation and Drawing
**Scope**: Highlight, underline, strikeout, drawing, shapes, comments, undo/redo.

**Deliverables**:
- Highlight tool: select text → apply highlight annotation (pdf.js `AnnotationEditorType.HIGHLIGHT`)
- Underline tool: select text → apply underline annotation
- Strikeout tool: select text → apply strikeout annotation
- Drawing tool: freehand ink (pdf.js `AnnotationEditorType.INK`)
- Shapes: rectangle, circle, line — pdf.js annotation overlay
- Comments/sticky notes: freeText annotation (pdf.js `AnnotationEditorType.FREETEXT`)
- Undo/Redo stack: command-pattern history for annotation additions/removals
- Annotation layer persistence: save → reload round-trip test criteria

**Dependencies**: M1 mode foundation; existing pdf.js annotation infrastructure

**Files/modules affected**: `src/renderer.js` (tool activation + state); new annotation command layer; existing `src/pdf-ops.js` usage

**Expected risks**: Ink annotation memory usage on multi-page docs; undo stack limits

**Testing requirements**:
- Unit: each annotation type creates correct pdf.js annotation
- Integration: add → undo → redo cycle preserves annotation
- Round-trip: save → reopen → annotation still present
- Existing 238 tests green

**Acceptance criteria**:
- Highlight/underline/strikeout work on selected text
- Freehand drawing renders as ink annotation
- Shapes render as pdf.js annotations
- Sticky note (freeText) editable via font/color UI
- Undo removes most recent annotation; redo restores
- Save → reopen round-trip preserves all annotations

**Estimated complexity**: Medium-low (annotation editors already exist in pdf.js)

**Exit conditions**: All annotation types functional; undo/redo cycle verified; round-trip tests passing

---

### M3 — Page Management
**Scope**: Insert, delete, reorder, rotate, extract, merge, split.

**Deliverables**:
- Insert pages: choose PDF → insert before/after/current page or end (pdf-lib `insertPdfPages`)
- Delete page: remove current page; prompt "PDF must keep at least one page"
- Reorder pages: drag-thumbnail reorder → `pdf-lib` page reorder (or pdf.js `rotate` + manual reconstruction)
- Rotate page: 90° clockwise; `pdf-lib rotatePage` — round-trip verified
- Extract page: remove current page to new unsaved document
- Merge PDFs: combine current PDF with selected files (pdf-lib `mergePdfs`)
- Split PDF: extract selected pages to new document
- Page thumbnail sidebar: drag-and-drop reorder UI

**Dependencies**: M1 mode foundation; pdf-lib structural ops already partially implemented (see `src/renderer.js` combine/insert/delete/rotate)

**Files/modules affected**: `src/renderer.js` (add page-thumbnail UI + commands); `src/pdf-ops.js` (ensure all structural ops covered); new `src/page-manager.js` or equivalent

**Expected risks**: pdf-lib `saveDocument()` round-trip reliability; page reorder with mixed content; undo stack after page operations

**Testing requirements**:
- Unit: each structural op produces valid PDF bytes
- Integration: add/delete/rotate → save → reopen → verify page count + order
- Merge/split → save → reopen → verify merged/split structure
- Existing 238 tests green

**Acceptance criteria**:
- Insert page before/after/current → new page appears at correct position
- Delete page (when >1 page) → removed; prompt when last page
- Rotate page (90°) → round-trip preserves rotation
- Merge with selected PDF → new document has combined pages
- Split document → new document has extracted pages
- Thumbnail drag-reorder → page order changes and persists after save

**Estimated complexity**: Medium (pdf-lib ops already exist; UI + command layer needed)

**Exit conditions**: All page operations functional; round-trip save/reopen verified for each; thumbnail UI operational

---

### M4 — Hybrid Content Editing
**Scope**: Existing text detection, supported text replacement, text overlay, image insertion, image positioning, font handling.

**Deliverables**:
- **Existing text detection**: long-press or "Edit Text" tool → detect text zones via pdf.js `getTextContent()` positions; display read-only overlay
- **Supported text replacement**: Only for PDFs where pdf.js can extract text with position info; replace via freeText annotation overlay (original text remains, new annotation on top)
- **Text overlay**: Add new freeText annotation at user-click position; font/color/ size panel (existing `applySelectedFont()` + `fontFamilyFor()`)
- **Image insertion**: `startImageStamp()` already exists; extend with resize handles and rotation handle (similar to selection outline)
- **Image positioning**: drag-to-move; corner drag-resize; rotation handle; aspect-lock toggle; snap to grid optional
- **Font handling**: `applySelectedFont()` already maps Unicode+Bijoy fonts; extend CSS variable `--pf-editor-font` for overlay text
- **Image resize/rotate**: pdf-lib `addImageStamp` currently uses fixed `widthRatio: 0.32`; make this user-configurable

**Dependencies**: M2 annotation foundation; existing font infrastructure; `src/editor-geometry.js` coordinate prototype

**Files/modules affected**: `src/renderer.js` (image selection + resize UI); `src/editor-geometry.js` (already prototyped); `src/pdf-ops.js` (make stamp width/height configurable); new text-detection logic

**Expected risks**: pdf.js cannot rewrite existing text — any "replacement" must be documented as overlay-on-top; coordinate mapping between viewport and page space for image handles

**Testing requirements**:
- Unit: text zone detection correctness on sample PDFs
- Integration: add text overlay → save → reopen → overlay present
- Image insert + resize + rotate → save → reopen → position/size preserved
- Font change → overlay text updates

**Acceptance criteria**:
- Long-press/Edit Text detects text zones (displays overlay bounds)
- "Replace text" inserts freeText annotation over existing (original stays selectable)
- New text annotation editable: font, size, color via UI
- Image stamp placed via click → resize handles appear → drag to move → corner resize → rotation handle
- Font selector (Unicode/Bijoy) updates overlay text immediately
- Save → reopen: all overlays positions/sizes preserved within pdf.js limitations

**Estimated complexity**: Medium-high (pdf.js limitation documentation required; new UI components)

**Exit conditions**: Text overlay + image stamp with resize/rotate functional; save/reopen round-trip verified; coordinate math tested at 50/100/200% × 0/90/180/270°

---

### M5 — Forms and Signature
**Scope**: Form fields, form filling, signature placement, signature validation, export.

**Deliverables**:
- Form field detection: pdf.js `acroForm` → list of text fields, checkboxes, radio buttons
- Form filling: user input → populate interactive form fields in pdf.js
- Signature placement: draw signature pad → place as stamp annotation on current page (already partially implemented via `insertSignature()` / `placeSignatureOnCurrentPage()`)
- Signature validation: visual confirmation that signature appears on page; cryptographic validation requires commercial SDK (deferred)
- Export form data: flatten form → export as PDF with filled values; or extract data as JSON
- Pre-filled forms: support importing PDF with existing form fields

**Dependencies**: M4 hybrid content editing; existing signature modal (`src/renderer.js` lines 691-789)

**Files/modules affected**: `src/renderer.js` (form field UI + filling logic); new `src/form-manager.js` or integrate into page manager; `src/preload.js` if additional IPC needed

**Expected risks**: pdf.js form field support varies by PDF producer; some PDFs have flat (non-interactive) forms

**Testing requirements**:
- Unit: form field detection on sample PDFs
- Integration: fill field → verify display; sign → verify placement on page
- Export form data → verify JSON output or flattened PDF
- Existing 238 tests green

**Acceptance criteria**:
- PDF with form fields → fields detected and listed
- User can type into text fields → value appears in pdf.js viewer
- Checkbox/radio button toggle → visual state changes
- Signature pad → draw → place on page as stamp → visible on page
- Form data export → JSON with field name/value pairs
- Flatten form → PDF with filled values (non-interactive)

**Estimated complexity**: Medium-low (pdf.js form API already partially usable; UI layer needed)

**Exit conditions**: Form field detection + filling functional; signature placement verified; form export operational

---

### M6 — OCR and Conversion
**Scope**: Scanned PDF recognition, searchable PDF, image to PDF, supported document conversion.

**Deliverables**:
- Scanned PDF OCR: `Tesseract.js` worker → recognize text → produce searchable PDF (pdf-lib text layer + embedded image)
- Searchable PDF: result of OCR; text extractable via `pdfDoc.getPageText()`; pdf.js search works
- Image to PDF: already partially implemented (`openImagesAsPdf()`, `imagesToPdf()`); convert dropped images → single-page or multi-page PDF
- Document conversion: PDF → image (PNG export per page); image → PDF (already covered)
- Supported formats: JPG, PNG, WebP, GIF, BMP, AVIF → PDF; PDF → PNG per page

**Dependencies**: M5 forms+signatures; Tesseract.js integration; `src/renderer.js` image export already exists

**Files/modules affected**: `src/renderer.js` (add OCR button + Tesseract worker); new `scripts/ocr-worker.mjs` or similar; `src/pdf-ops.js` (assemble searchable PDF from OCR results)

**Expected risks**: OCR accuracy varies by image quality; Tesseract.js WASM binary ~5–10 MB startup cost; Bengali language pack required for Bangla OCR

**Testing requirements**:
- Unit: Tesseract worker initializes; OCR result is valid UTF-8
- Integration: scanned PDF → OCR → searchable PDF → text extractable
- Image → PDF → reopen → image present + position preserved
- Existing 238 tests green

**Acceptance criteria**:
- Scanned (image-only) PDF loaded → OCR button available
- OCR runs on all pages or selected page(s)
- Resulting PDF has text layer → `pdfDoc.getPageText()` returns content
- Search in pdf.js works on OCR result
- JPG/PNG dropped → new PDF opens with image(s) placed correctly
- Bengali OCR (if language pack available) produces readable Bangla text

**Estimated complexity**: Medium (Tesseract.js integration + UI; OCR accuracy variable)

**Exit conditions**: OCR pipeline functional on at least one test corpus; image→PDF conversion verified; existing tests green

---

### M7 — Security and Advanced Features
**Scope**: Password protection, permanent redaction, metadata editing, document comparison, batch operations.

**Deliverables**:
- Password-protected file open: dialog for owner/user password; `pdfDoc.getData()` decryption before rendering
- Permanent redaction: (if commercial SDK approved — otherwise documented as "not available in free version; visual cover-up only, labeled honestly")
- Metadata editing: PDF metadata (title, author, subject, keywords) via pdf-lib `PDFDocument.getMetadata()` / `PDFDocument.setMetadata()`
- Document comparison: (commercial SDK add-on; or basic outline diff — not in free scope)
- Batch operations: multiple file drops → combine/convert batch; output to user-chosen folder

**Dependencies**: M6 OCR; commercial SDK decision (Nutrient/Apryse/MuPDF); existing IPC security

**Files/modules affected**: `src/main.js` (password prompt + decryption); `src/pdf-ops.js` (metadata); new `src/security-manager.js`; `src/renderer.js` (UI for password + metadata)

**Expected risks**: AGPL incompatibility if MuPDF chosen; commercial cost if Nutrient/Apryse; OCR accuracy variability

**Testing requirements**:
- Unit: password decryption succeeds/failed correctly
- Integration: open password-protected PDF → render pages; redaction (if available); metadata edit → save → reopen → metadata preserved
- Existing 238 tests green

**Acceptance criteria**:
- Owner password → PDF renders normally
- User password → partial/restricted access (if supported)
- Metadata edit → save → reopen → metadata matches
- (If redaction available) Visual cover-up → original text not extractable/searchable
- Batch convert 5 images → 5 PDFs opened sequentially

**Estimated complexity**: Medium-high (depends on SDK availability; password + metadata already partially in pdf-lib)

**Exit conditions**: Password + metadata functional; redaction decision documented; existing tests green

---

### M8 — Production Release
**Scope**: Regression tests, performance testing, Windows packaging, visual smoke tests, production release candidate.

**Deliverables**:
- Regression test suite: expand existing 238 Jest tests; add PDF regression; add mode-switch tests; add structural-op round-trips
- Performance testing: large PDF rendering (≥100 pages); editing history limits (e.g., max 50 undo steps); memory pressure testing
- Windows packaging: `npm run make` + `npm run dist`; verify installer (NSIS) produces working exe; shell verbs registered; uninstall cleanup
- Visual smoke tests: splash screen → open PDF → zoom → annotate → save → reopen; dark theme toggle; theme persistence
- Release candidate: `npm run dist` → signed installer; verify SHA-256; publish to GitHub Releases

**Dependencies**: M0–M7 all complete; engine selection finalized; licensing confirmed

**Files/modules affected**: `package.json` (existing scripts); `src/main.js` (already has make/dist); `forge.config.js`; `assets/brand/`; CI workflow `.github/workflows/ci-cd.yml`; new test files

**Expected risks**: Installer signing (code signing cert required for Publisher Name); large PDF performance; undo stack memory

**Testing requirements**:
- Regression: all M1–M7 unit + integration tests
- Performance: large PDF (≥100 pages) render time; editing history limit stability
- Windows packaging: `npm ci` → `npm run make` → `npm run dist` → verify .exe + .nsi uninstall
- Visual smoke: end-to-end flow from splash to save/reopen

**Acceptance criteria**:
- `npm ci` clean install + `npm test` → 238+ new tests passing
- `npm run make` → `dist/PuthiFlow-win32-x64/PuthiFlow.exe` produced
- `npm run dist` → `installer/PuthiFlow-Setup-1.0.0.exe` produced
- Installer NSIS uninstall removes all shell verbs + command subkeys
- Visual smoke: splash → open PDF → annotate → save → reopen → all content present
- Dark theme toggle → persists across sessions (localStorage or userPreferences)
- 14 intentional ESLint warnings only; 0 errors

**Estimated complexity**: Medium (packaging already verified; test expansion + performance benchmarking)

**Exit conditions**: Release candidate built and signed; all regression tests passing; Windows packaging verified; visual smoke passed

---

## Milestone Dependency Chain

```
M0 → M1 → M2 → M3 → M4 → M5 → M6 → M7 → M8
```

**Critical path**: M0 (engine selection) → M1 (mode foundation) → M2 (annotations) → M3 (page mgmt) → M4 (hybrid editing) → M5 (forms/signatures) → M6 (OCR) → M7 (security) → M8 (release)

**Gates between milestones**:
- After M0: Engine selection finalized; PoC results recorded
- After M1: Mode switch functional; dirty-state flow verified
- After M2: All annotation types + undo/redo round-trips
- After M3: All page ops + thumbnail UI
- After M4: Text overlay + image stamp with resize/rotate
- After M5: Form filling + signature placement
- After M6: OCR on at least one test corpus; image→PDF verified
- After M7: Password + metadata; redaction decision documented
- After M8: Release candidate; all regression passing

**Technical decision gates** (require user approval):
1. **Engine selection** (M0): pdf.js + pdf-lib continue, or switch to commercial SDK? Cost vs capability trade-off.
2. **OCR backend** (M6): Tesseract.js only, or integrate commercial OCR add-on?
3. **Redaction strategy** (M7): Document "not available in free version" vs pursue commercial SDK for permanent redaction.
4. **Commercial budget** (throughout): If Nutrient/Apryse costs approved, roadmap shifts to accommodate licensing.

**Estimated timeline**: Not invented; gates depend on user approval and budget availability.

---

## Implementation Order

The following implementation order follows the M0–M8 milestone chain, specifying the sequence and dependencies for transforming PuthiFlow into an Adobe Acrobat-inspired PDF Productivity Suite. Each phase builds upon the previous, with gate criteria before proceeding to the next milestone.

### Phase 1: Viewer/Editor Mode Foundation (M1)
- **UI Separation**: Implement mode controller toggling between `"view"` and `"editor"` mode
- **Document-State Preservation**: Save/restore current page, zoom, scroll position, selection, undo history across mode switches
- **Toolbar States**: View toolbar (nav, zoom, search, print) always visible; Editor toolbar (text, draw, highlight, stamp, image, organize) revealed on mode switch
- **Dirty-State Flow**: Prompt on exit from editor mode with unsaved changes; save-or-discard on view mode entry
- **Deliverable**: `src/mode-controller.js` module; updated `updateUi()` to check `state.mode`; "View PDF" / "Edit PDF" button in UI

### Phase 2: Editor Toolbar & Tool Panels (M1 continued / M2 start)
- **Editor Toolbar**: Reveal/hide based on mode — `toolText`, `toolDraw`, `toolHighlight`, `toolSign`, `toolImage`
- **Tool Panels**: Property panels for font selection (Unicode/Bijoy), image resize handles, layer order, annotation parameters
- **Mode-Visibility Logic**: CSS/display toggles; `state.toolsVisible` flag; `setActiveTool()` respects mode
- **Deliverable**: Updated `src/renderer.js` toolbar logic; new CSS classes for mode-aware visibility

### Phase 3: Annotation, Text Insertion & Drawing (M2)
- **Highlight/Underline/Strikeout**: pdf.js `AnnotationEditorType.HIGHLIGHT/INK/FREETEXT` — select text, apply annotation
- **Freehand Drawing**: Ink annotation mode; point accumulation; memory management (cap at 50 strokes per doc)
- **Shapes**: Rectangle, circle, line — pdf.js annotation overlay with color/size params
- **Text Insertion**: FreeText annotation (sticky notes) — click position, editable via font/color/size UI; `fontFamilyFor()` + `--pf-editor-font` CSS var
- **Undo/Redo Stack**: Command-pattern history for all annotation/drawing additions/removals; cap at 50 steps; snapshot document state at checkpoints
- **Deliverable**: Annotation command layer; undo/redo integration; round-trip save/reopen tests

### Phase 4: Page Management & Save/Export (M3 + M4 overlap)
- **Page Operations**: Insert (before/after/end), Delete (when >1 page), Reorder (thumbnail drag-and-drop), Rotate (90° CW), Extract (to new unsaved doc), Merge (with selected PDFs), Split (extract pages to new doc)
- **Thumbnail Sidebar**: Drag-reorder UI; page order changes persist after save
- **Image Positioning**: Place image stamp → resize handles (corner drag, edge drag, rotation handle) → aspect-lock toggle → snap to grid optional
- **Save/Export Architecture**: `getWorkingBytes()` (pdfDoc.saveDocument() → pdf-lib → ArrayBuffer, fallback to `state.sourceBytes`); `savePdf()` (dialog or default path); `exportCurrentPageImage()` / `exportAllPagesImages()` (PNG to user-chosen folder, does NOT modify PDF)
- **Font Handling**: `applySelectedFont()` maps Unicode+Nirmala UI/Vrinda/Noto Sans Bengali/Bijoy names; CSS variable `--pf-editor-font` for overlay text; embed limitation documented (no fontkit → no embedded Bangla PDFs)
- **Deliverable**: Page manager UI + commands; save workflow verified; image stamp with resize/rotate; round-trip preservation at 50/100/200% × 0/90/180/270°

### Phase 5: Forms, Signatures & OCR (M5 + M6)
- **Form Fields**: pdf.js `acroForm` detection → text fields, checkboxes, radio buttons; user input → populate; export as JSON or flattened PDF
- **Signature Placement**: Draw signature pad → place as stamp annotation on current page; visual confirmation; cryptographic validation deferred (commercial SDK)
- **OCR Pipeline**: Tesseract.js worker → recognize text → produce searchable PDF (pdf-lib text layer + embedded image); Bengali language pack evaluation; `pdfDoc.getPageText()` returns content; pdf.js search works on OCR result
- **Deliverable**: Form field UI + filling; signature placement; OCR button + worker; searchable PDF verification

### Phase 6: Windows Build & End-to-End Testing (M8)
- **Windows Packaging**: `npm run make` → `dist/PuthiFlow-win32-x64/PuthiFlow.exe`; `npm run dist` → `installer/PuthiFlow-Setup-1.0.0.exe`
- **NSIS Uninstall**: Removes all 28 verb roots + 27 command subkeys; version marker 3 auto-repair on new launch
- **Visual Smoke Tests**: Splash screen → open PDF → zoom → annotate → save → reopen → all content present; dark theme toggle persistence; brand marks (favicon, logo) correctly extracted from installer
- **E2E 49-Check Validation**: All packaged E2E checks passing (splash, navigation, annotations, structural ops, image/export, theme, installer, workflows)
- **Regression Test Suite**: Expand existing 238 Jest tests; add PDF regression; add mode-switch tests; add structural-op round-trips; `npm ci` clean install → `npm test` → 238+ tests passing
- **Performance Benchmarks**: Large PDF (≥100 pages) render time < 8 seconds; zoom in/out < 150 ms; save 50-page doc < 5 seconds; memory after 10 open/close cycles < 150 MB growth; undo stack after 50 operations < 200 MB
- **Deliverable**: Release candidate; signed installer (when code-signing cert available); all regression passing; visual smoke passed; 0 ESLint errors; 14 intentional warnings only

---

## Milestone Dependency Chain (reiterated)

```
M0 → M1 → M2 → M3 → M4 → M5 → M6 → M7 → M8
```

**Critical path**: M0 (engine selection: pdf.js + pdf-lib) → M1 (mode foundation) → M2 (annotations + undo/redo) → M3 (page management + thumbnail UI) → M4 (hybrid content: text overlay + image stamp resize/rotate) → M5 (forms + signatures + OCR) → M6 (OCR pipeline verification) → M7 (password + metadata + redaction decision) → M8 (release candidate + Windows packaging + E2E validation)

**Gates between milestones** (require user approval):
1. **M0**: Engine selection finalized; PoC results recorded (pdf.js + pdf-lib continuation)
2. **M1**: Mode switch functional; dirty-state flow verified (view↔editor toggle + prompts)
3. **M2**: All annotation types + undo/redo round-trips (highlight, underline, strikeout, freeText, ink)
4. **M3**: All page ops + thumbnail UI (insert, delete, rotate, merge, split + drag-reorder)
5. **M4**: Text overlay + image stamp with resize/rotate; round-trip at 50/100/200% × 0/90/180/270°
6. **M5**: Form filling + signature placement; form export JSON; signature stamp on page
7. **M6**: OCR on at least one test corpus; searchable PDF → text extractable + pdf.js search works
8. **M7**: Password + metadata functional; redaction decision documented (free-version status or commercial SDK)

**Estimated timeline**: Not invented; gates depend on user approval and budget availability. Free-first strategy (pdf.js + pdf-lib) enables M0–M6 without commercial cost; M7+ depends on budget for Nutrient/Apryse commercial SDK if permanent redaction or advanced form/signature features are required.

---

## Risks and Mitigations

| Risk | Impact | Likelihood | Mitigation |
|---|---|---|---|
| pdf.js cannot edit existing text | Core UX blocked if not documented | High | Mode A only: overlays only; honest labeling; no "redact" claim |
| AGPL incompatibility with MuPDF | Cannot use MuPDF without commercial license | High (licensing) | Stick with pdf.js + pdf-lib for M0-M6; commercial only if budget approved |
| Tesseract OCR accuracy variable | OCR deliverable may not meet quality | Medium | Benchmark on test corpus; document accuracy limitations; fallback to manual re-OCR |
| Windows installer signing | Code signing cert required for publisher name; costs money | Medium | Use unverified installer for now; add signing in M8 when cert available |
| Large PDF performance | Rendering slow >50 pages; memory pressure | Medium | Virtualized rendering (visible pages only); editing history cap (50 steps) |
| Undo stack growth | Memory bloat with many operations | Medium | Cap undo steps; snapshot document state at checkpoints |
| Bengali Unicode embedding | No fontkit → cannot embed Bangla PDFs | Medium (E3 spike) | Mode A only: font names displayed; rasterized Bangla images if needed; E3 spike to evaluate fontkit pipeline |
| Commercial budget not approved | Roadmap stalls at M7+ | Medium | Free-first strategy continues with pdf.js + pdf-lib; commercial evaluated separately |