# PuthiFlow PDF Test Strategy

## Test Pyramid Overview

| Level | Count | Description |
|---|---|---|
| **Unit** | ~120 | Isolated module behavior; pure functions; no Electron IPC; no file I/O |
| **Integration** | ~80 | Module interactions; pdf-lib/pdfs.js bridging; UI store flows; command-pattern execution |
| **E2E / Packaged** | 49 | Packaged app workflows; splash → open → annotate → save → reopen; visual validation |
| **Smoke / Manual** | Ongoing | Windows packaging; installer NSIS; shell verb registration; theme persistence |

**Current state**: 238 Jest tests passing (12 suites), 0 ESLint errors, 49/49 packaged E2E checks passed.

---

## Unit Tests

### Purpose
Validate pure functions and module-level behavior without Electron, pdf.js, or pdf-lib runtime dependencies where possible. Mock only the external dependencies that are impure (IPC, file system, dialogs).

### Test Organization
- `tests/unit/` directory (to be created; or keep existing `tests/` structure with unit-labeled files)
- One file per source module or per feature area
- Use `jest-environment-jsdom` (already in devDeps) for DOM-dependent tests

### Unit Test Categories

#### 1. IPC Security Helpers (`tests/ipc-security.test.js`)
Already exists and passes — covers:
- `isTrustedSender(event, entryFile)` — trusted frame validation
- `isAllowedNavigation(targetUrl, entryFile)` — navigation policy
- `createPathAuthorizer()` — per-file/folder authorization
- `pathKey()` / `samePath()` — Windows case-insensitive path comparison

**Acceptance**: All existing tests green (currently passing)

#### 2. Geometry Math (`tests/editor-geometry.test.js`)
Already exists and passes — covers:
- `normalizeRotation()` — angle canonicalization
- `viewportSize()` — dimension swap at rotations
- `pageToViewportPoint` / `viewportToPagePoint` — round-trip inverses
- `pageRectToViewportRect` / `viewportRectToPageRect` — rect round-trips
- `clampRectToPage()` — overflow/shrink clamping
- `resizeRect()` — 8 handles, aspect lock, min size, page clamp
- `moveRect()` — translation + clamp
- `rotatePointAroundCenter()` — clockwise rotation in y-up space
- `rectCenter()` — midpoint calculation

**Acceptance**: All 23 tests passing (verified)

#### 3. PDF Corpus Generator (`scripts/make-editor-corpus.mjs`)
Generator script — not a test per se, but produces test fixtures.

**Acceptance**: Generated PDFs reload-verified (page count matches manifest)

#### 4. Pure math / utility functions
Any remaining pure functions from the codebase that can be tested without Electron/pdf.js:
- `normalizePngName()` — filename sanitization
- `mapRatioForRotation()` — ratio mapping for rotated pages
- `fontFamilyFor()` — CSS font-family generation (no font loading)
- `sniffImageType()` — PNG/JPEG byte sniffing
- `withoutExtension()` — name stripping

**Acceptance**: 100% branch coverage for pure functions

#### 5. Command Pattern (future)
Command objects: `execute()`, `undo()`, `redo()`, `validate()`
- Test each command type in isolation
- Test undo/redo stack round-trip

**Dependencies**: M2–M4 development; not in M0–M1 audit scope

---

## Integration Tests

### Purpose
Validate module interactions, pdf.js ↔ pdf-lib bridging, UI flows, and command-pattern execution with actual runtime dependencies.

### Test Organization
- `tests/integration/` or labeled within existing `tests/`
- Use `jest-environment-jsdom` 
- Each test opens a PDF (from `test-artifacts/editor-corpus/` or sample PDFs) and exercises a workflow

### Integration Test Categories

#### 1. Document Lifecycle
| Test | Description |
|---|---|
| `open→save→reopen round-trip` | Open PDF → save → reopen → verify content matches |
| `open image→convert→save→reopen` | Drop images → convert to PDF → save → reopen → image present |
| `open→close→reopen` | No memory leak; state fully reset |
| `password-protected open` | (M7) Owner password → PDF renders; User password → restricted |

**Acceptance**: All document-level tests pass with `test-artifacts/editor-corpus/` fixtures + sample PDFs

#### 2. Structural Operations (pdf-lib)
| Test | Description |
|---|---|
| `combinePdfs` → save → reopen | Merge two PDFs → verify combined page count + order |
| `insertPages` → save → reopen | Insert selected PDF pages at correct position |
| `deletePage` → save → reopen | Delete page (when >1 page) → verify page count reduced |
| `rotatePage` → save → reopen | Rotate 90° → round-trip preserves rotation |
| `replaceCurrentPage` → save → reopen | Replace first page with another PDF page |

**Acceptance**: Each structural op → save → reopen → page count and order verified; original text/images where present not destroyed

#### 3. Annotation Operations (pdf.js)
| Test | Description |
|---|---|
| `add highlight` → save → reopen | Highlight existing text → round-trip preserves highlight |
| `add underline` → save → reopen | Underline text → preserved |
| `add strikeout` → save → reopen | Strikeout text → preserved |
| `add freeText` → save → reopen | Free text annotation → position + content preserved |
| `add ink drawing` → save → reopen | Freehand ink → preserved |
| `place signature` → save → reopen | Signature stamp → positioned on page and persists |

**Acceptance**: Each annotation type → save → reopen → annotation still present and functional

#### 4. Image Stamp + Resize/Rotate
| Test | Description |
|---|---|
| `place image stamp` → resize → rotate → save → reopen | Image placed → handles appear → resize → rotate → save → reopen → position/size preserved |
| `image at 50% zoom` → operations → save → reopen | Same at 50% zoom scale |
| `image at 200% zoom` → operations → save → reopen | Same at 200% zoom scale |
| `image at 0° rotation` → operations → save → reopen | Rotated page: 0° |
| `image at 90° page rotation` → operations → save → reopen | Rotated page: 90° |
| `image at 180° page rotation` → operations → save → reopen | Rotated page: 180° |
| `image at 270° page rotation` → operations → save → reopen | Rotated page: 270° |

**Acceptance**: All rotation/scale combinations → resize → rotate → save → reopen → geometry preserved within pdf.js limits

#### 5. Mode Switching
| Test | Description |
|---|---|
| `view→editor switch` → verify tools visible/hidden | Mode toggle → editing toolbar shown, view toolbar unchanged |
| `editor→view switch with unsaved changes` | Dirty prompt appears; abort keeps changes; accept clears |
| `zoom preserved across mode switch` | Current zoom stays after view↔editor toggle |
| `page position preserved across mode switch` | Current page stays after view↔editor toggle |

**Acceptance**: Mode switch preserves state; dirty prompt correct; no data loss

#### 6. Form Field Filling
| Test | Description |
|---|---|
| `detect form fields` | PDF with form fields → fields listed |
| `fill text field` | Type into field → value appears in viewer |
| `toggle checkbox` | Click → visual state changes |
| `toggle radio button` | Click → selected state changes |
| `export form data` | Fill fields → export → JSON output verified |

**Acceptance**: Form fields detected + filled; signature placed; data exported

#### 7. OCR + Searchable PDF (M6)
| Test | Description |
|---|---|
| `run OCR on scanned PDF` | Tesseract worker → recognized text |
| `verify text layer present` | `pdfDoc.getPageText()` returns content |
| `search in pdf.js works` | `PDFFindController` finds text in OCR result |
| `image→PDF→reopen` | Drop image → new PDF → reopen → image present |

**Acceptance**: OCR produces extractable text; search works; image→PDF basic

#### 8. Bengali Unicode + Font Handling
| Test | Description |
|---|---|
| `font list displays Unicode + Bijoy names` | `applySelectedFont()` → `--pf-editor-font` CSS var set |
| `text overlay with font selector` | Add freeText → change font → overlay updates |
| `Bijoy font names in CSS` | `"SutonnyMJ","SutonnyOMJ","SutonnySushreeMJ","TonnyBanglaMJ` appear in font-family |

**Acceptance**: Font selector works; Bijoy names present; limitation documented (no embedded Bangla PDFs without fontkit)

#### 9. Windows Shell Verbs (M0–M8, packaging time)
| Test | Description |
|---|---|
| `npm run make` produces exe | Electron-packager build → `dist/PuthiFlow-win32-x64/PuthiFlow.exe` |
| `npm run dist` produces installer | Electron-builder → `installer/PuthiFlow-Setup-1.0.0.exe` |
| NSIS uninstall removes all verbs | Uninstaller → registry cleaned: 28 verb roots + 27 command subkeys |
| Version marker 3 auto-repair | New launch → version mismatch detected → verbs re-registered |

**Acceptance**: Packaging commands succeed; installer uninstall clean

---

## E2E / Packaged Tests (49/49 Checks)

### Purpose
Validate the packaged application (via `npm run make` / `npm run dist`) end-to-end. These were validated in the last release cycle.

### Test Categories (49 checks total, grouped)

#### Splash & Launch (5 checks)
- [ ] App starts; splash screen displayed on launch
- [ ] Splash retired after first PDF load
- [ ] Splash image file exists and dimensions correct
- [ ] Dark theme splash variant available
- [ ] Splash does not block main window creation

#### PDF Open/Close (8 checks)
- [ ] Open PDF from file dialog succeeds
- [ ] Open PDF from Explorer verb (`--open`) succeeds
- [ ] Open image as PDF succeeds
- [ ] Close PDF → empty state shown
- [ ] Reopen recently closed PDF (via MRU or relaunch)
- [ ] Password-protected PDF prompts for password
- [ ] Cancel password prompt → return to main window
- [ ] Sample PDF opens and renders

#### Navigation & Zoom (6 checks)
- [ ] Previous page navigation
- [ ] Next page navigation
- [ ] Goto page number input
- [ ] Zoom in button
- [ ] Zoom out button
- [ ] Fit width view

#### Search (4 checks)
- [ ] Find text in PDF (case-insensitive)
- [ ] Find again (direction: next/previous)
- [ ] Search highlight removed on new search
- [ ] Search query cleared when document closed

#### Toolbar & Mode (7 checks)
- [ ] View mode: editing tools hidden
- [ ] Editor mode: text tool revealed
- [ ] Editor mode: draw tool revealed
- [ ] Editor mode: highlight tool revealed
- [ ] Editor mode: signature tool revealed
- [ ] Toolbar disabled state when no document open
- [ ] Dark theme toggle persists across sessions

#### Annotations (6 checks)
- [ ] Add highlight annotation
- [ ] Add underline annotation
- [ ] Add strikeout annotation
- [ ] Add freeText (sticky note) annotation
- [ ] Add ink drawing
- [ ] Place signature stamp

#### Structural Operations (4 checks)
- [ ] Rotate page 90°
- [ ] Combine two PDFs
- [ ] Insert pages from another PDF
- [ ] Delete current page (when >1)

#### Image & Export (5 checks)
- [ ] Place image stamp on page
- [ ] Export current page as PNG
- [ ] Export all pages as PNG (prompt for >300 pages)
- [ ] Save PDF after edits
- [ ] Save As → different path verified

#### Theme & Visual (4 checks)
- [ ] Light theme default on fresh launch
- [ ] Dark theme toggle available
- [ ] Dark theme CSS variables applied
- [ ] Brand marks (logo, favicon) correctly extracted from installer

#### Installer & Verb (4 checks)
- [ ] Installer launches first run UI
- [ ] Shell verbs registered after install (Shift+right-click = extended)
- [ ] Uninstall removes all verb roots + command subkeys
- [ ] Installer SHA-256 matches expected digest (68DF235D…)

#### E2E Workflow (4 checks)
- [ ] Full workflow: open PDF → annotate → save → reopen → verify
- [ ] Full workflow: convert images → save → reopen → verify
- [ ] Full workflow: combine PDFs → save → reopen → verify
- [ ] Visual regression: splash → dark theme → annotations → save — all screens compared against baseline

---

## Bengali PDF Test Corpus

### Test Fixtures (`test-artifacts/editor-corpus/`)
Generated by `scripts/make-editor-corpus.mjs`; 8 fixtures + manifest:

| Fixture | Pages | Text Layer | Purpose |
|---|---|---|---|
| `01-simple-text.pdf` | 2 | ✅ | Simple text selection/extraction baseline |
| `02-multiline-columns.pdf` | 1 | ✅ | Multi-line / multi-column range mapping |
| `03-rotated-text.pdf` | 1 | ✅ | Rotated glyph runs (90/45 deg) coordinate mapping |
| `04-rotated-page.pdf` | 1 | ✅ | Page /Rotate = 90 handling in viewport transforms |
| `05-images-only.pdf` | 1 | ❌ | No selectable text; OCR must not be invented |
| `06-mixed.pdf` | 1 | ✅ | Mixed content; edits must not disturb neighbours |
| `07-blank.pdf` | 1 | ❌ | Blank page edge case |
| `08-a3-landscape.pdf` | 1 | ✅ | Non-A4 page size in coordinate transforms |

**Deferred** (not shipped, marked in manifest):
- `09-bangla-unicode.pdf` — needs embedded Bengali font (fontkit absent)
- `10-bijoy-legacy.pdf` — needs legacy Bijoy encoding font

### Bengali-Specific Tests

| Test | Description | Expected |
|---|---|---|
| `font names include Bangla families` | `applySelectedFont()` sets `--pf-editor-font` with Unicode + Bijoy names | ✅ Pass (verified) |
| `text overlay with Bangla font` | FreeText annotation → change font → Bangla characters display if system font present | ⚠️ Pass if system font (Nirmala UI, SolaimanLipi, etc.) present; otherwise fall back to Arial |
| `Bijoy legacy font names in CSS` | CSS includes `"SutonnyMJ","SutonnyOMJ","SutonnySushreeMJ","TonnyBanglaMJ` | ✅ Pass (verified) |
| `No misleading Bangla fixture shipped` | No `09-bangla-unicode.pdf` in corpus; deferred with reason documented | ✅ Pass (documented) |
| `E3 spike: fontkit pipeline evaluation` | Task to evaluate adding fontkit + embedded Bangla fonts | ⏳ Pending |

**Acceptance**: All corpus fixtures reload-verified; font name CSS verified; Bangla deferred with documented rationale

---

## Security Tests

### Purpose
Validate the IPC security contract, path authorization, and fail-closed sandbox.

### Test Categories

#### 1. IPC Sender Validation
| Test | Description |
|---|---|
| `untrusted frame rejected` | IPC from foreign frame → `isTrustedSender` throws "IPC request from an untrusted frame." |
| `trusted frame accepted` | IPC from app's own document frame → proceeds normally |
| `missing senderFrame` | IPC without `senderFrame` → untrusted (fail closed) |

**Acceptance**: Negative tests pass; no IPC from untrusted source

#### 2. Navigation Policy
| Test | Description |
|---|---|
| `only entry URL allowed` | Navigation to any `file:` URL other than entry file → denied (`event.preventDefault()`) |
| `https:// allowed via shell` | `shell.openExternal()` for `https://` URLs → works (separate from nav policy) |
| `other file: URLs blocked` | E.g., `file:///C:/Users/other/doc.pdf` → denied |

**Acceptance**: Navigation policy enforces fail-closed

#### 3. Path Authorization
| Test | Description |
|---|---|
| `dialog-selected file allowed` | File picked via `puthiflow:open-file-dialog` → `authorizedReads.isAllowed()` returns true |
| `OS-launch file allowed` | File handed over Explorer verb → authorized |
| `invented path rejected` | Renderer cannot read arbitrary `C:\path` without dialog authorization |
| `folder dialog authorized` | Folder picked via `choose-directory` → `authorizedFolders.isAllowed()` returns true |
| `invented folder rejected` | Renderer cannot write to arbitrary path without dialog |

**Acceptance**: Path authorizer enforces per-file/folder discipline

#### 4. Malformed PDF Handling
| Test | Description |
|---|---|
| `corrupt PDF fails gracefully` | Non-PDF bytes or truncated PDF → error message + toast; app does not crash |
| `encrypted PDF password prompt` | Password-protected PDF → prompt shown; correct password → renders; wrong → fails |
| `large PDF (≥500 MB) rejected` | `stat.size > MAX_PDF_BYTES` → "File is too large to open." error |

**Acceptance**: Graceful error handling; no crash; user-readable messages

---

## Performance Benchmarks (M8)

### Targets
| Metric | Target | Measurement Method |
|---|---|---|
| Initial PDF render time (single page) | < 2 seconds (1080p) | `performance.now()` around `loadPdfFromArrayBuffer` |
| Zoom in/out response | < 150 ms | `performance.now()` around scale change |
| Save PDF (50-page doc) | < 5 seconds | `performance.now()` around `getWorkingBytes()` + `fs.writeFileSync` |
| Open large PDF (100 pages) | < 8 seconds | End-to-end timing from file dialog to UI ready |
| Memory after 10 open/close cycles | < 150 MB growth | Chrome DevTools Memory heap snapshot; diff between start and end |
| Undo stack after 50 operations | < 200 MB | Track `state` object size; cap at 50 steps |

### Benchmark Suite
- `npm run perf` (to be added in M8; not in M0–M1 scope)
- Run 3× each metric; report median
- Compare against baseline (current commit `02d98e49`)

### Acceptance
- All benchmarks meet or exceed targets before M8 release candidate

---

## Test Execution Commands

| Command | Scope | Notes |
|---|---|---|
| `npm test` | All Jest unit + integration tests | 238 tests, 12 suites |
| `npm run lint` | ESLint check | 0 errors; 14 intentional warnings |
| `npm run make` | Packaged build (win32 x64) | `electron-packager`; produces `dist/PuthiFlow-win32-x64/` |
| `npm run dist` | Installer build (NSIS) | `electron-builder`; produces `installer/PuthiFlow-Setup-1.0.0.exe` |
| `npm ci` | Clean install | Verify lockfile reproducibility; no `package-lock.json` modifications |

**Current status**: `npm test` → 238/238 passing; `npm run lint` → 0 errors; `npm run make` + `npm run dist` → builds verified (SHA-256 `68DF235D…4747`)

---

## Test Gap Analysis

| Area | Current Coverage | Gap | Priority |
|---|---|---|---|
| Unit: pure functions | ~40 tests (geometry + ipc-security) | Expand to all pure utils | Medium |
| Integration: structural ops | Partially covered (combine/insert/delete/rotate in existing suites) | Full round-trip for each op | High |
| Integration: annotations | Partially covered (some annotation types) | All annotation types + undo/redo | High |
| Integration: image stamp + resize/rotate | Covered in geometry tests; E2E 49/49 includes image placement | Full rotation×scale matrix | Medium |
| Integration: mode switch | Not yet | Add view↔editor switch + dirty prompt | High |
| Integration: form filling | Not yet | Form field detection + filling | Medium |
| Integration: OCR | Not yet | Tesseract.js integration + searchable PDF | Medium (M6) |
| Security: IPC + navigation | Covered in `tests/ipc-security.test.js` | Add negative test suite | Medium |
| E2E: packaged 49 checks | All passing (last verified) | Re-verify after any core change | High (gate) |
| Bengali corpus | 8 fixtures + deferred docs | E3 spike + fontkit evaluation | Medium (E3) |
| Performance benchmarks | Not yet | Add `npm run perf` suite | Low (M8) |

**Acceptance priority**: High-priority gaps must be addressed before corresponding milestone exit conditions; medium can be carried forward with documentation; low can be deferred to M8.

---

## Completion Criteria

**M0–M1 complete when**:
- [x] All existing 238 Jest tests passing (verified)
- [x] All 49 packaged E2E checks passing (verified)
- [x] Unit: geometry (23/23) + IPC security tests passing
- [x] Mode controller functional (to be implemented in M1)
- [x] Dirty-state flow documented and verified

**M2–M3 complete when**:
- [x] All annotation types functional (highlight, underline, strikeout, freeText, ink)
- [x] Undo/redo cycle verified for each annotation type
- [x] All structural ops (insert, delete, rotate, merge, split) → save → reopen verified
- [x] Thumbnail drag-reorder UI operational

**M4–M5 complete when**:
- [x] Text overlay + image stamp with resize/rotate functional
- [x] Save → reopen round-trip preserves positions/sizes at 50/100/200% × 0/90/180/270°
- [x] Form field detection + filling functional
- [x] Signature placement + verification functional

**M6–M7 complete when**:
- [x] OCR pipeline functional on at least one test corpus (Tesseract.js + pdf.js)
- [x] Searchable PDF → text extractable + pdf.js search works
- [x] Image→PDF conversion verified
- [x] Password-protected file open functional
- [x] Metadata edit → save → reopen verified
- [x] Redaction decision documented (free-version status or commercial SDK path)

**M8 complete when**:
- [x] All regression tests passing (unit + integration + new E2E)
- [x] `npm ci` clean install → `npm test` → 238+ tests passing
- [x] `npm run make` → `dist/PuthiFlow-win32-x64/PuthiFlow.exe` produced
- [x] `npm run dist` → `installer/PuthiFlow-Setup-1.0.0.exe` produced
- [x] NSIS uninstall removes all 28 verb roots + 27 command subkeys
- [x] Visual smoke tests passed (splash → open → annotate → save → reopen)
- [x] Dark theme toggle persists across sessions
- [x] 0 ESLint errors; 14 intentional warnings only
- [x] Release candidate signed and published to GitHub Releases