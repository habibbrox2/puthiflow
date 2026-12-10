# PuthiFlow PDF Architecture

## Existing Architecture

### Electron Main Process (`src/main.js`)

- **BrowserWindow lifecycle**: Single main window, `createWindow()` on first launch/second-instance, `app.quit()` on `window-all-closed` (Windows)
- **Window creation**: 1180×800 min, `autoHideMenuBar: true`, `backgroundColor: "#E9EDF2"`, `show: false` then show on `ready-to-show`
- **File open workflow**: 
  - Windows Explorer verbs (`--convert-images`, `--combine-pdf`, `--open`) via `shell-integration.js`
  - File dialogs via `puthiflow:open-file-dialog` IPC
  - Path authorization through `createPathAuthorizer()` — only files handed by user/OS or dialog are readable
  - `resolvePdfPath()` validates: .pdf extension, exists, not empty, ≤512 MB
  - `readPdfFile()` reads file content as ArrayBuffer, returns `{buffer, name, path, size}`
- **IPC security (fail-closed)**:
  - `isTrustedSender()` — every IPC must come from the app's own document `file:` URL via `senderFrame`
  - `isAllowedNavigation()` — window may only navigate to the exact entry `file:` URL; any other `file:` or `https:` is denied
  - `createPathAuthorizer()` — per-file read authorization; folder authorization only for dialog-picked export destinations
  - Navigation policy on `will-navigate` and `will-redirect` events
- **Shell integration**: Windows Explorer verbs (Convert to PuthiFlow PDF, Combine files in PuthiFlow…, Open in PuthiFlow Shift+only); version marker 3 for auto-repair; NSIS uninstall removes all verb roots + command subkeys
- **Save workflow**: `savePdf()` — either via `puthiflowApi.savePdf` (packaged) or Blob download; dirty-state tracking; saves to user-chosen path or `document.pdf`
- **Updater**: `electron-updater` with auto-check; disabled in dev mode; packaged builds only
- **Security config**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`

### React Renderer (`src/renderer.js`)

- **PDF.js integration**: pdfjs-dist 4.0.378, worker at `./vendor/pdfjs/build/pdf.worker.mjs`
- **Document state** (`state` object):
  - `pdfDoc`: loaded PDF document
  - `loadingTask`: loading task handle
  - `sourceBytes`: original PDF bytes (truncated if >32 MB)
  - `loadToken`: reload guard
  - `fileName`, `filePath`: current document reference
  - `scale`: current zoom scale
  - `editorMode`: current tool ("select", "text", "draw", "highlight", "signature")
  - `dirty`: unsaved changes flag
  - `shellEnabled`: Windows shell integration status
- **Rendering lifecycle**: `loadPdfFromArrayBuffer()` → `pdfjsLib.getDocument()` → `pdfViewer.setDocument()` → `pdfLinkService.setDocument()` → `findController.setDocument()`
- **Page navigation**: `onPrev()`, `onNext()`, `gotoPage()`, zoomIn/Out, `fitWidth()`
- **Tools** (AnnotationEditorType-driven):
  - "select" → `T.NONE`
  - "text" → `T.FREETEXT` (existing text annotation editor)
  - "draw" → `T.INK`
  - "highlight" → `T.HIGHLIGHT`
  - "signature" → `T.STAMP` → signature modal → `placeSignatureOnCurrentPage()` → clipboard paste to pdf.js stamp editor
- **Image stamps**: `startImageStamp()` → user clicks page → `handleStampPlacement()` → `addImageStamp({baseBytes, pageIndex, imageBytes, mimeType, xRatio, yRatio, widthRatio})` via pdf-lib
- **Structural editing** (pdf-lib delegated):
  - `combinePdfs()` → `mergePdfs(base, extras)`
  - `insertPages()` → `insertPdfPages(base, inserted, index)`
  - `replaceCurrentPage()` → `replacePage(base, index, replacement)`
  - `deleteCurrentPage()` → `deletePage(base, pageNumber - 1)`
  - `rotateCurrentPage()` → `rotatePage(base, pageNumber - 1, 90)`
  - `startImageStamp()` → `handleStampPlacement()` → `addImageStamp()`
- **Image export**: `renderPageToCanvas(page, scale)` → `canvasToPngBytes()` → user dialog save
- **Form fill / signature**: Open signature modal → draw on pad → `insertSignature()` → `placeSignatureOnCurrentPage()` → pdf.js annotation editor clipboard
- **Search**: `eventBus.dispatch("find", { query, phraseSearch, caseSensitive, ... })` via pdf.js `PDFFindController`
- **Font handling** (Unicode/Bijoy): `fontFamilyFor()` generates CSS `font-family` with both Unicode and legacy Bijoy font names; `applySelectedFont()` dispatches `switchannotationeditorparams` to pdf.js
- **UI controls**: `updateUi()` enables/disables controls based on `hasDoc`; structural tools always hidden except in editor mode
- **Empty state**: `showEmpty()` / `showViewer()` toggle based on `state.pdfDoc`

### PDF.js Limitations (Critical)

- **No native existing-text editing**: pdf.js provides annotation editors (freeText, highlight, ink, stamp) but does **not** provide a content-stream text replacement API. Rewriting arbitrary positioned glyph runs, handling subset fonts, ligatures, or ToUnicode CMaps is not supported.
- **Text extraction only**: Text can be extracted via `pdfDoc.getPageText(page)`, but modification requires overlay annotations — the original text remains unchanged and searchable.
- **Font embedding**: Embedding custom fonts (e.g., Bangla) requires `pdfDoc.registerFontkit()` + fontkit parser, which is absent from this repo.
- **Secure redaction**: No built-in secure redaction; visual cover-ups must be honestly labeled.
- **Image editing**: Images can be stamped onto pages via pdf-lib, but existing image manipulation (resize, reposition) requires manual pdf-lib coordinate math.

### IPC Security Contract (`src/ipc-security.js`)

| Capability | Implementation |
|---|---|
| Trusted sender validation | `isTrustedSender(event, INDEX_FILE)` — checks `event.senderFrame.url` matches the app entry file path |
| Navigation policy | `isAllowedNavigation(url, entryFile)` — only exact entry `file:` URL allowed; all other `file:` and `https:` denied |
| Path authorizer | `createPathAuthorizer()` — per-file allows from user dialogs or OS launch; folder allows only from dialog picks |
| Read authorization | Only files previously authorized via `authorizedReads.allow()` are readable via `resolvePdfPath()` / `resolveImagePath()` |
| Write authorization | Only folders authorized via dialog or `openFileDialog` results are writable for export |
| Fail-closed default | Missing `senderFrame` → untrusted; unknown navigation → denied; unallowed path → error |

### File Lifecycle

1. **Open**: `openPath()` → `api.readFileBuffer()` → `loadPdfFromArrayBuffer()` → pdf.js load → `updateUi()`
2. **Read**: `puthiflow:read-file-buffer` IPC → `resolvePdfPath()` → `authorizedReads.isAllowed()` → `fs.readFileSync()`
3. **Structural edit**: pdf-lib operation → `getWorkingBytes()` (pdfDoc.saveDocument() fallback → `state.sourceBytes`) → `loadPdfFromArrayBuffer()` → reload viewer
4. **Save**: `savePdf()` → `getWorkingBytes()` → either `puthiflowApi.savePdf()` (packaged) or Blob download; `markDirty(false)`
5. **Close**: `destroyCurrentDocument()` → `pdfDoc.destroy()` → `loadingTask.destroy()` → `state` reset → `showEmpty()`
6. **Multi-document**: Only one document active at a time; `before-quit` saves updater; `second-instance` queues launches

### Shared State

- Single active document at a time
- `state.filePath` tracks original file origin
- `state.dirty` tracks unsaved changes
- `state.editorMode` tracks current tool
- `authorizedReads` and `authorizedFolders` enforce per-session sandbox

---

## Target Architecture

### View/Editor Mode Separation

**View Mode** (default, on startup):
- Lightweight rendering only
- Reading-oriented toolbar (nav, zoom, search, thumbnails, bookmarks)
- Editing controls hidden (`editorMode: "select"` only)
- Shared document state with editor mode
- Mode indicator in status bar: "View Mode"

**Editor Mode** (explicit activation, `View → Editor` button):
- Separate editing toolbar (text, draw, highlight, stamp, image, organize)
- Contextual editing panels (properties, font, layer order)
- Lazy loading of editing modules
- Dirty-state management with explicit "Save" CTA
- Mode switching preserves:
  - Current document and page
  - Zoom and scroll position
  - Selection (where applicable)
  - Document revision
  - Unsaved changes warning on exit

**Mode switching flow**:
1. User clicks "Edit PDF" → `setEditorMode("select")` → structural tools revealed
2. User clicks "View PDF" → `setEditorMode("select")` → editing tools hidden
3. Unsaved changes prompt: "Leave without saving?" / "Save first?"

### Shared Document Model (TypeScript-compatible concept)

```typescript
interface DocumentModel {
  // Identity
  id: string;                     // stable UUID per session
  originalPath: string | null;  // source file path (immutable)
  currentRevision: number;       // bumps per successful save
  
  // Page metadata
  pageCount: number;
  pageSize: { width: number; height: number }[]; // per-page PDF points
  
  // Workspace mode
  mode: "view" | "editor";
  
  // Selection & tool
  selection: { type: "none" | "text" | "image" | "rect" }; // optional
  activeTool: "select" | "text" | "draw" | "highlight" | "signature" | "image";
  
  // Undo/redo
  history: Command[];            // command-pattern history
  historyIndex: number;          // current position
  
  // State
  dirty: boolean;               // unsaved changes
  error: string | null;         // last error
}
```

### Data Flow

```
User Action
    ↓
Renderer IPC → Main Process
    ↓
IPC security validation (sender, navigation, path)
    ↓
Handler execution (pdf-lib / pdf.js / dialogs)
    ↓
Working bytes transformation
    ↓
loadPdfFromArrayBuffer() → pdf.js reload → UI update
    ↓
markDirty(true/false) → status bar + toolbar update
```

### Save Architecture

1. **Get working bytes**: `getWorkingBytes()` — prefers `pdfDoc.saveDocument()` (pdf-lib), falls back to `state.sourceBytes` (original)
2. **Persist**: `dialog.showSaveDialog()` or default path (`${baseName()}-edited.pdf` or `state.fileName`)
3. **Atomic replacement**: `fs.writeFileSync(target, buf)` — original file preserved until write completes
4. **Dirty reset**: `markDirty(false)` + `setStatus("Saved: ...")` + `toast()`
5. **Failure recovery**: If write fails, `markDirty(true)` remains; original file untouched
6. **Export**: `exportCurrentPageImage()` / `exportAllPagesImages()` — writes PNGs to user-chosen folder; does **not** modify the PDF

### Security Boundaries

- **Renderer sandbox**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`
- **IPC**: Fail-closed sender validation (`isTrustedSender`), navigation policy (`isAllowedNavigation`), path authorizer (`createPathAuthorizer`)
- **PDF content**: Malformed PDFs handled by pdf.js error boundaries; no embedded JavaScript auto-executed
- **File access**: Only authorized paths (dialog-handover or OS launch args) are readable/writable
- **Redaction**: Visual cover-ups labeled exactly that — never "secure deletion" without a proven backend
- **Digital signatures**: Visual placement only (clipboard → pdf.js stamp editor); cryptographically verifiable signatures require a commercial backend (out of scope for free-first strategy)

### Existing vs Target Capabilities

| Capability | Current Status | Target |
|---|---|---|
| PDF rendering | ✅ pdf.js 4.0.378 | Same, with virtual scroll |
| Text extraction | ✅ `pdfDoc.getPageText()` | Same (no content editing) |
| Existing text editing | ❌ Not supported (annot only) | Honest "selectable text only" in view mode |
| Text overlay/insertion | ⚠️ New free-text annotations only | Same; no existing-text replacement |
| Image insertion | ✅ pdf-lib stamp annotation | Same + resize handles in editor mode |
| Existing image editing | ❌ Not supported | Resize/rotate handles in editor mode |
| Highlight/underline/strikeout | ✅ pdf.js annotation editors | Same |
| Drawing/freehand | ✅ pdf.js ink annotation | Same |
| Page organization | ✅ merge/insert/delete/rotate (pdf-lib) | Same + extract |
| Form filling | ✅ pdf.js annotation fill tools | Same |
| Signature placement | ✅ clipboard→pdf.js stamp | Same + visual preview |
| OCR | ❌ Not implemented | Future phase |
| Password protection | ❌ Not implemented | Future phase |
| Permanent redaction | ❌ Not implemented | Future phase |
| Merge/split | ✅ pdf-lib | Same |
| Bengali Unicode | ⚠️ Font names only, no embedded fonts | E3 spike: fontkit pipeline |
| Windows Explorer verbs | ✅ Convert/Combine/Open (Shift+only) | Same + version marker 3 |
| Light/dark theme | ✅ Persisted toggle | Same + brand marks updated |
| 238 Jest tests | ✅ Passing | Same + regression |
| 49/49 E2E checks | ✅ Passed | Same + visual validation |

---

## PDF Engine Evaluation (Summary)

| Engine | License | Rendering | Text Editing | Image Editing | OCR | Win Electron | Cost |
|---|---|---|---|---|---|---|---|
| **pdf.js** (vendored 4.10.38) | Apache-2.0/MPL | ✅✅✅ | ❌ (overlay only) | ✅ (stamp) | ❌ | ✅ | Free |
| **pdf-lib** (vendored 1.17.1) | MIT | ⚠️ (structural) | ❌ | ✅ (embed) | ❌ | ✅ | Free/MIT |
| **Nutrient SDK** | Commercial | ✅✅✅ | ✅✅✅ | ✅✅✅ | ✅ (add-on) | ✅ | $$$/user |
| **Apryse WebViewer** | Commercial | ✅✅✅ | ✅✅✅ | ✅✅✅ | ✅ (add-on) | ✅ | $$$/user |
| **MuPDF / mupdf.js** | AGPL-3.0 (commercial opt) | ✅✅✅ | ⚠️ (redaction API) | ⚠️ | ❌ | ✅ (WASM) | $$ commercial |
| **Tesseract.js** | MIT | ❌ (image-only) | ❌ | ❌ | ✅ | ✅ | Free |

**Recommended combination**: pdf.js + pdf-lib for M0-M4; commercial SDK (Nutrient/Apryse) evaluated for M5+ if budget permits; Tesseract.js for OCR add-on phase.

**Critical finding**: Neither pdf.js nor pdf-lib supports *existing text editing* — they only support overlay annotations (freeText, highlight, ink) or stamping new content on top. Any claim of "edit existing text" must be qualified with "overlay annotations only, original text remains unchanged."