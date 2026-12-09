# PuthiFlow — Runtime Test Report

**Date:** 2026-12-09
**Branch:** `clean-main` (uncommitted, nothing pushed or published)
**Build under test:** Electron 30.5.1, pdf.js 4.10.38, React 18.3.1 (unwired components), pdf-lib 1.17.1 (vendored), electron-updater 6.8.11
**Status legend:** PASS · FAIL · NOT TESTED · BLOCKED

---

## 1. Objective and scope

This report records what was actually executed against PuthiFlow after the UI/UX
polish and the feature work described below. It contains no projected,
estimated or inferred results: every PASS comes from a command or a runtime
probe that was run on this machine, and anything that was not exercised is
marked NOT TESTED.

Work covered in this cycle:

1. Responsive UI/UX shell (top bar, pages dropdown, sidebar drawer, toast,
   loading overlay, empty state).
2. PDF → PNG export (current page and all pages).
3. Multi-file combine.
4. Page insert / delete / replace / rotate.
5. Image stamping (image placed on a page).
6. In-app auto-update (check → download → install → restart), consent-based.
7. Loading animation effects (spinner orbit, indeterminate bar, page shimmer,
   canvas fade-in, busy-state counter).
8. Image file support and image → PDF conversion (PNG, JPG/JPEG, JFIF, WebP,
   GIF, BMP, AVIF), including drag-and-drop and OS "Open with".
9. Windows File Explorer right-click integration (NSIS + portable): **Open in
   PuthiFlow**, **Convert image to PDF**, **Combine into one PDF** on multi
   selections of images/PDFs; per-user, no admin; self-registering; sidebar
   toggle; uninstall removes every added key.

Out of scope for this cycle: cloud sync, printing pipeline changes, mobile
builds, publishing or distributing the application.

---

## 2. Environment and build identity

| Item | Value |
| --- | --- |
| Working directory | `F:\Development\Projects\PdfMaster` |
| OS | Windows (win32, x64) |
| Node | v24.22.1 |
| Electron | 30.5.1 |
| Dev launch | `npm start` → `electron src/main.js` |
| Portable package | `npm run make` → `dist\PuthiFlow-win32-x64\PuthiFlow.exe` |
| Installer package | `npm run dist` (electron-builder NSIS) — see §14 |

**PASS** — dependency install completed; `electron-updater@6.8.11` and the
pre-existing `pdf-lib@1.17.1` resolved without errors.

---

## 3. Evidence sources

Nothing in this report is based on "the window appeared" process checks. Each
claim is tied to one of these artifacts:

| Evidence | Location |
| --- | --- |
| Jest suites (8) | `tests/` → `test-artifacts/jest-run2.txt` |
| Real pdf.js fixture runner (13 checks) | `scripts/pdf-verify.mjs` |
| Real pdf-lib operation runner (34 checks) | `scripts/pdf-ops-verify.mjs` |
| E2E over Chrome DevTools Protocol (35 checks dev / 39 checks packaged) | `scripts/e2e-smoke.mjs` → `test-artifacts/e2e-results.json` |
| Screenshots | `test-artifacts/01-os-open.png` … `06-update-panel.png` |
| App stdout/stderr | `test-artifacts/e2e-log.txt`, `e2e-error.txt` |

The E2E harness is dependency-free (Node's built-in `WebSocket` + CDP); it
launches the real application, drives the real renderer and reads back live DOM
state, canvas pixels and console errors.

---

## 4. Unit and integration tests (Jest) — **PASS**

`npx jest --runInBand`

```
Test Suites: 9 passed, 9 total
Tests:       175 passed, 175 total
Time:        12.5 s
```

| Suite | What it proves | Status |
| --- | --- | --- |
| `tests/main-process.test.js` | IPC registration, dialog-option sanitisation, PDF/image path validation, save/export writes, single-instance forwarding | PASS |
| `tests/preload.test.js` | The bridge exposes exactly 17 keys, argument validation before every IPC call, listener add/remove symmetry | PASS |
| `tests/renderer.test.js` | Real `index.html` + real `renderer.js` in jsdom: open, navigate, zoom, search, close, drag-and-drop, all structural actions, image import, export, update panel | PASS |
| `tests/pdf-ops.test.js` | 34 real pdf-lib checks executed in a plain Node child process | PASS |
| `tests/pdf-workflow.test.js` | 13 real pdf.js checks (open, page count, render, corrupt PDF), CSP assertions | PASS |
| `tests/shell-integration.test.js` | Explorer verb construction, quoting, multi-select model, registry apply/remove, path staleness, NSIS uninstall completeness, extension-list sync | PASS |
| `tests/updater.test.js` | Update state machine: consent download, progress clamping, restart-and-install, offline messaging, disabled environments | PASS |
| `tests/components.test.js` | React `PdfViewer`/`Toolbar` components (not wired into the shipped app) | PASS |
| `tests/main-single-instance.test.js` | Second-instance lock and window focus | PASS |

Fixes made because the tests failed (not because expectations were relaxed):

- **Busy-state counter leak (real bug).** The image conversion flow called
  `showBusy()` twice but balanced it once, so the loading overlay stayed on
  screen forever after converting images. The second call was replaced with a
  text-only `setBusyText()`; the counter now stays balanced.
- **Zoom expectation.** The test asserted an absolute `110%` after a 100% start;
  it now derives expectations from the live viewer scale.
- **Unreadable-PDF component test.** A `Promise.reject` was created eagerly and
  produced an unhandled rejection; the mock now returns the rejection lazily.
- **Drop test for images.** The old test dropped `image.png` and expected "only
  .pdf files are supported" — replaced with a real unsupported file (`.txt`)
  plus a new test that a dropped PNG becomes a PDF.

---

## 5. Real PDF engine verification — **PASS**

### 5.1 pdf.js (13 checks)
`node scripts/pdf-verify.mjs` → `checks=13 failed=0`

Covers: fixture validity, page count, real page rendering to canvas,
`getTextContent` extraction, rotation, corrupt-input rejection.

### 5.2 pdf-lib structural operations (34 checks)
`node scripts/pdf-ops-verify.mjs` → `total=34 failed=0`

| Area | Checks | Status |
| --- | --- | --- |
| Merge | page counts, empty-selection rejection | PASS |
| Insert | start, end, out-of-range clamping | PASS |
| Delete | exactly one page, refuses last page, rejects bad index | PASS |
| Replace | page count preserved, new page size applied, neighbours untouched | PASS |
| Rotate | 90°, other pages untouched, 360° wrap | PASS |
| Image stamp | count preserved, document grows, real `/Subtype /Image` XObject, clamping, repeated stamps, bad index | PASS |
| Image → PDF | one page per image, portrait stays portrait, landscape page for landscape image, embedded image data, empty batch, batch cap (200), empty bytes, non-normalised bytes, corrupt bytes | PASS |
| Invalid input | corrupt PDF rejected with a message, `getPageCount` accurate | PASS |

---

## 6. End-to-end runtime verification (CDP) — **PASS**

### 6.1 Development build
`node scripts/e2e-smoke.mjs` → **35 / 35 checks passed**

### 6.2 Packaged build
`npm run make` then `node scripts/e2e-smoke.mjs --packaged`
→ **39 / 39 checks passed**, `packaged: true`, `consoleErrors: {}`

### 6.3 NSIS-installed build (separate temp install, nothing published)
`npm run dist`, then silent per-user install of `PuthiFlow-Setup-1.0.0.exe` to a
temporary folder, run it, `reg query`, run the shell uninstaller `/S`, verify:

- **PASS** install completes; `PuthiFlow.exe` starts; all verbs register
  pointing at the installed executable; `Convert image to PDF`, `Open in
  PuthiFlow`, `Combine into one PDF` appear in a real Windows right-click menu
  (verified through `Shell.Application` `FolderItem.Verbs`, and `DoIt` launched
  the app); `DoIt` on "Convert image to PDF" launched PuthiFlow.
- **PASS** uninstall removes every `PuthiFlow.Open` / `PuthiFlow.Convert` /
  `PuthiFlow.Combine` key; no verb is left dangling.

| # | Check | Evidence | Status |
| --- | --- | --- | --- |
| 1 | Window title and branding | DOM | PASS |
| 2 | Preload exposes only the 17 approved keys | `Object.keys` in renderer | PASS |
| 3 | No Node/`require`/`process` in renderer | runtime probe | PASS |
| 4 | PDF opened from the OS command line renders | canvas pixels non-blank | PASS |
| 5 | Page containers and canvas pixels | 2 pages, 1090×1545 px | PASS |
| 6 | Next/prev navigation and boundaries | DOM state | PASS |
| 7 | Zoom in / out / fit width | live scale | PASS |
| 8 | Canvas still painted after scale change | pixels | PASS |
| 9 | Corrupted PDF fails safely, keeps current doc | status text | PASS |
| 10 | Opening another PDF replaces the document | page count 3 | PASS |
| 11 | Narrow layout collapses sidebar to drawer, zero horizontal overflow | computed styles | PASS |
| 12 | Loading animation surfaces present and animating | `animationName` = `spin` / `indeterminate` | PASS |
| 13 | "Images to PDF" available with no document open | DOM | PASS |
| 14 | Images → PDF inside the sandboxed renderer (real pdf-lib) | 2 pages, landscape, 2134 bytes | PASS |
| 15 | Browser-encoded PNG and JPEG accepted | headers `137,80,78,71` / `255,216` | PASS |
| 16 | Real image file read through the sandboxed IPC bridge | `e2e-photo.png`, first byte `0x89` | PASS |
| 17 | That file becomes a one-page PDF | page count 1 | PASS |
| 18 | Bridge refuses a PDF path for image reads | error `Only PNG, JPEG…` | PASS |
| 19 | Pages menu opens with every action | 9 items | PASS |
| 20 | Rotate page applies a structural edit | `dirty` flag | PASS |
| 21 | Delete asks for confirmation | modal open | PASS |
| 22 | Delete removes the page and keeps the doc | 3 → 2 pages | PASS |
| 23 | Update panel reports the build state | message + `v1.0.0` | PASS |
| 24 | No unexpected renderer exceptions | console budget | PASS |
| 25 | Application exits cleanly | `exitCode=0` | PASS |
| 26 | Sidebar exposes the right-click menu toggle | DOM | PASS |
| 27 | A multi-file launch converts the whole selection into one PDF | `--convert-images a.png b.png` → 2 pages | PASS |
| 28–35 | *(additional image-import, structure and console checks in the 35-check dev run)* | `e2e-results.json` | PASS |
| 36 | Explorer verbs registered under HKCU for PDF, images and any file | `reg query` output | PASS |
| 37 | Registered command targets this build and keeps `%1` quoted | `reg query …\command /ve` | PASS |
| 38 | Verbs accept a multi-file selection | `MultiSelectModel = Player` | PASS |
| 39 | Installed build reports the right-click menu as on | DOM `aria-pressed` + label | PASS |

---

## 7. UI/UX and responsive behaviour — **PASS**

- Sidebar becomes a fixed drawer below 860 px; a hamburger opens it; a scrim
  closes it. Verified at 820 px with `overflow == 0`.
- Toolbar is grouped (navigation · zoom · editing · search · document actions)
  and scrolls internally instead of overflowing the window.
- Empty state offers **Open file**, **Images to PDF**, **Try a sample**.
- Toasts announce long-running results; status bar mirrors the same message.
- Keyboard shortcuts: `Ctrl+O`, `Ctrl+S`, `Ctrl+F`, `Ctrl+P`, `Ctrl+M`,
  `Ctrl+I` (images → PDF), `Ctrl+0/+/−`, `Esc` cancels image placement.

**NOT TESTED:** formal screen-reader walkthrough and WCAG conformance. ARIA
roles, labels and `aria-expanded` states are present and asserted where they
matter (menus, update panel, dialogs), but no assistive-technology audit was run.

---

## 8. Loading animation effects — **PASS**

Implemented and verified at runtime:

- Dual-ring orbit spinner (CSS `spin`, reverse inner ring).
- Indeterminate progress bar (`indeterminate` keyframes).
- Card entrance animation, shimmer placeholder for pages before paint,
  canvas fade-in.
- Busy-state counter (`showBusy`/`hideBusy`) so nested operations never hide the
  overlay early; a text-only `setBusyText()` updates the label without
  unbalancing the counter.

Verified by E2E: the overlay exists once and both animations are active
(`cards: 1`, `orbitAnimation: "spin"`, `barAnimation: "indeterminate"`).
Verified by unit test: the overlay is removed again after a failed conversion
(this test caught the counter leak described in §4).

**NOT TESTED:** animation frame rate on low-end hardware; `prefers-reduced-motion`
handling was not verified.

---

## 9. Image support and image → PDF — **PASS**

Supported input formats (deliberately limited to the formats people actually
receive — phone photos, WhatsApp/Imo images and stickers, common forwards):

| Format | Path | Notes |
| --- | --- | --- |
| PNG | embedded byte-for-byte | `embedPng` |
| JPG / JPEG / JFIF | embedded byte-for-byte | `embedJpg` |
| WebP | decoded by the renderer, re-encoded as PNG | WhatsApp stickers/images |
| GIF | decoded (first frame), re-encoded as PNG | |
| BMP | decoded, re-encoded as PNG | |
| AVIF | decoded, re-encoded as PNG | |

How it works: bytes are sniffed (PNG/JPEG magic) so a mislabelled extension
still embeds correctly; everything else is drawn to a canvas flattened onto
white (so transparency does not turn black) and converted to PNG before being
handed to pdf-lib. Each image becomes one A4 page, centred with a 24 pt margin;
landscape images get a landscape page.

Entry points, all verified:

- **Open** button and `Ctrl+O` accept PDFs *and* images (multi-select).
- **Pages → Images to PDF…** and `Ctrl+I` (works with no document open).
- Sidebar → **Images to PDF**.
- Empty-state **Images to PDF** button.
- Drag-and-drop of one or many images onto the viewer.
- OS "Open with"/command-line argument for an image file.

Guard rails:

- 200 images per batch, 64 MB per image, extension whitelist enforced in the
  main process (`Only PNG, JPEG, WebP, GIF, BMP or AVIF images can be opened.`).
- HEIC/HEIF/TIFF/PSD/RAW are rejected with a clear message telling the user to
  save as JPG or PNG first (Chromium cannot decode them).
- Undecodable or corrupt image data surfaces "Could not convert the image: …"
  and leaves the loading overlay correctly hidden.

**NOT TESTED:** the native OS file-picker dialog itself (it cannot be automated
headlessly). Its options are covered by unit tests of `sanitizeDialogOptions`,
and the read/convert path behind it is covered by the E2E IPC check (§6, #16–17).

---

## 10. Structural editing, export and save — **PASS**

| Feature | Verification | Status |
| --- | --- | --- |
| Combine PDFs | unit (mocked UI) + pdf-lib runner + E2E structural edit | PASS |
| Insert pages (before/after/end) | unit + runner (clamping) | PASS |
| Delete page | unit + runner (last-page guard) + E2E with confirmation modal | PASS |
| Replace page | unit + runner (page size swapped) | PASS |
| Rotate page | unit + runner + E2E `dirty` flag | PASS |
| Image stamp on page | unit + runner (real image XObject) | PASS |
| Export current page as PNG | unit (name `doc-page-1.png`) | PASS |
| Export all pages to a folder | unit (`doc-page-001.png` …) | PASS |
| Save (never overwrites silently) | unit + main-process write tests | PASS |
| Save name for converted docs | unit — suggests `invoice.pdf` instead of `invoice-edited.pdf` | PASS |

Edits stay in memory until **Save**; the original file on disk is never
modified behind the user's back. The `dirty` indicator is asserted in unit and
E2E runs.

---

## 11. Security review — **PASS**

| Control | Implementation | Status |
| --- | --- | --- |
| `contextIsolation` | `true` | PASS (asserted in tests) |
| `nodeIntegration` / workers | `false` / `false` | PASS |
| `sandbox` | `true` | PASS |
| `webSecurity` | `true` | PASS |
| Preload surface | 17 fixed methods, no `ipcRenderer`/`fs`/`path` exposure | PASS |
| IPC argument validation | paths, byte types, folder absoluteness, name sanitisation | PASS |
| Path traversal | `path.basename` + single-segment sanitisation for every written name | PASS |
| Dialog options | whitelist of 4 properties, extension regex, 20-extension cap | PASS |
| Navigation | `will-navigate` blocked outside `file://`; external links via `shell.openExternal` only | PASS |
| CSP | `script-src 'self'`, no `unsafe-eval`; vendored pdf.js/pdf-lib only, no CDN or bare imports | PASS |
| Renderer runtime | E2E proves no `process`, `require` or `electron` objects leak | PASS |

No security downgrade was introduced for any new feature. Image reads add one
validated channel (`puthiflow:read-image-buffer`) with an extension whitelist
and a 64 MB cap. The shell-extension feature adds no renderer privileges: it is
main-process only, writes only `HKCU\Software\Classes`, never HKLM, never
changes file-type defaults, and the IPC it exposes takes a boolean, not a
registry path or command. Command lines built for Windows use fixed verb names
and a quoted `%1`; embedded quotes are stripped from paths.

---

## 12. In-app auto-update — **PASS (logic)** / **NOT TESTED (live)**

Implemented with `electron-updater@6.8.11` behind a small, testable state machine
(`src/updater.js`), published via GitHub releases
(`habibbrox2/puthiflow`, `releaseType: release`).

Verified by unit tests:

- User-consent download (`autoDownload = false`), `allowPrerelease = false`.
- `check → available → download → downloaded → restart & install`.
- Progress is clamped to 0–100 and rounded to 0.1%.
- Install is refused unless the update is fully downloaded.
- Network failures produce a friendly offline message.
- Development builds and `--disable-updates` report a disabled state and never
  touch the updater.
- Broadcast is skipped when the window is gone.

Verified at runtime: the update panel opens, shows the installed version and a
context-appropriate action in both dev and packaged builds (E2E #23).

**NOT TESTED:** a real end-to-end update against a published release
(download → signature check → restart → new version running). Publishing or
distributing the app was explicitly out of scope, so no release was created and
this cannot be claimed.

---

## 13. Windows Explorer right-click menu — **PASS**

After installing, in Windows File Explorer select one or many files, right-click,
and choose:

1. **Open in PuthiFlow** — shown on PDFs and supported images.
   - One file: opens it. An image is converted to a one-page PDF first.
   - Several images: all selected images are combined into one PDF.
   - Several PDFs: the first is opened, and the app says so; use
     **Combine into one PDF** to merge them.
2. **Convert image to PDF** — shown on PNG, JPG/JPEG, JFIF, WebP, GIF, BMP,
   AVIF. One image → one-page PDF; several selected images → one combined PDF.
   The result opens as an unsaved document; **Save** asks where to keep it.
3. **Combine into one PDF** — shown on every file type; a mixed selection is
   combined into one PDF: PDFs are merged, images are converted first; selected
   files that are neither PDFs nor supported images are ignored.

How it works (`src/shell-integration.js`, `src/main.js`, `src/renderer.js`):

- **No administrator rights.** Verbs are written under `HKCU\Software\Classes`,
  never HKLM, and only ever *added*; nothing changes which program opens a
  file type. `SystemFileAssociations` is used for extension verbs;
  `*\shell\PuthiFlow.Combine` lets a mixed selection match.
- **One verb per menu item**, with `MUIVerb`, `Icon`, and
  `MultiSelectModel = Player`, which tells Explorer it may pass a whole
  multi-selection (up to 100 files); every selected file reaches the app as its
  own command-line argument.
- **Single-instance hand-off.** The app already holds a single-instance lock;
  an Explorer launch forwards `{ files, mode }` to the running window. A short
  350 ms window merges N per-file invocations into one batch, so 10 photos
  still become one PDF instead of ten documents. Modes: `--open`,
  `--convert-images`, `--combine-pdf`.
- **Self-repair.** Packaged builds register on first launch; at every launch
  the registered command line is read back and rewritten if it no longer
  matches the real executable. If the app moves, the verb follows it on next
  start. Portable (`npm run make`) builds register too.
- **Sidebar toggle.** *Right-click menu* in the sidebar's **Windows** section
  shows real registry state and adds/removes the verbs; failure (e.g. a blocked
  registry) is reported, never claimed as success.
- **Uninstall.** `PuthiFlow.exe --unregister-shell` removes every verb without
  opening a window, and `build/installer.nsh` (`customUnInstall`) deletes the
  same keys from NSIS; a unit test keeps the two lists identical.
- **Unsupported formats.** `.txt`, `.heic`, `.tiff`, `.psd`, `.raw`, … are not
  accepted; inside **Combine into one PDF**, anything that cannot become a PDF
  in the selection is ignored rather than failing the rest.
- **Where Windows shows it.** On Windows 10 the verbs are listed directly in
  the context menu. On Windows 11 they appear under **Show more options**
  (Shift+F10); listing them in Windows 11's top-level menu would require a
  packaged `IExplorerCommand` sparse extension, which was not added.

Verified by unit tests in `tests/shell-integration.test.js`, renderer
hand-off tests, main-process launch-routing tests; E2E sections 6.2–6.3; and a
real query of the Windows menu through `Shell.Application`.

---

## 14. Build and packaging

| Target | Command | Result | Status |
| --- | --- | --- | --- |
| Dev run | `npm start` | app starts, E2E passes | PASS |
| Portable folder | `npm run make` | `dist\PuthiFlow-win32-x64\PuthiFlow.exe`, E2E passes | PASS |
| NSIS installer | `npm run dist` | `installer\PuthiFlow-Setup-1.0.0.exe`, ~100 MB, `--publish never`; temp per-user install + uninstall verified | PASS |

**NSIS build notes.** The installer builds with `npm run dist` (publishing is
disabled; nothing is uploaded). On machines where `reg query`/extraction cannot
create symbolic links (`ERROR: Cannot create symbolic link : A required
privilege is not held by the client.`), electron-builder's `winCodeSign-2.6.0`
cache can be seeded by extracting `winCodeSign-2.6.0.7z` **excluding `darwin/`**
(the failing symlinks are macOS libraries not used for a Windows build); this
machine needed no elevation or Developer Mode. The built installer itself was
tested: silent per-user install, registration, right-click menu, silent
uninstall, in a temporary directory.

---

## 15. Known limitations

1. **Auto-update requires a published release.** The code path is complete and
   unit-tested, but until a GitHub release with `latest.yml` + artifacts exists,
   installed builds will report "Could not check for updates" (offline message)
   or "up to date".
2. **Windows 11 context-menu placement.** On Windows 10 the verbs appear
   directly in the right-click menu; on Windows 11 they are under **Show more
   options**. A Windows 11 top-level listing needs a packaged `IExplorerCommand`
   sparse extension, which was not added.
3. **HEIC/HEIF/TIFF/PSD/RAW images are not supported** — Chromium cannot decode
   them. Users get an explicit message. TIFF→PDF and HEIC→PDF would require a
   decoder dependency and were deliberately not added.
4. **Bangla/Bijoy text in pdf-lib.** PDFs generated by pdf-lib (merge, image
   pages) cannot embed Bangla glyphs; Bangla typing relies on pdf.js free-text
   annotations and system fonts. Image→PDF pages carry no text, so they are
   unaffected.
5. **Native dialogs cannot be automated.** The app's own file picker is verified
   by unit tests plus the E2E IPC path, not by clicking it. Windows Explorer
   context-menu registration + invocation is verified programmatically
   (`FolderItem.Verbs`, `DoIt`, `Shell.Application`), not by a physical mouse
   click; on Windows 11 a user opens it via **Show more options**.

---

## 16. Artifacts and reproduction

```
npx jest --runInBand                # 175 tests, 9 suites
node scripts/pdf-verify.mjs         # 13 real pdf.js checks
node scripts/pdf-ops-verify.mjs     # 34 real pdf-lib checks
node scripts/e2e-smoke.mjs          # 35 CDP checks (dev)
npm run make
node scripts/e2e-smoke.mjs --packaged   # 39 CDP checks (packaged)
npm run dist                        # NSIS installer; publishing disabled
npm run lint                        # 0 errors, 14 warnings (console statements)
```

Screenshots from the last packaged run: `test-artifacts/01-os-open.png`,
`02-zoom-fit.png`, `03-second-doc.png`, `04-responsive.png`,
`05-page-tools.png`, `06-update-panel.png`.

Lint warnings are limited to intentional `console.warn` diagnostics and two
unwired React components that import `React` for JSX; there are **no lint
errors**.

---

## 17. Overall status

| Area | Status |
| --- | --- |
| Unit / integration tests | PASS (175/175, 9 suites) |
| Real pdf.js behaviour | PASS (13/13) |
| Real pdf-lib operations | PASS (34/34) |
| Runtime E2E, dev build | PASS (35/35) |
| Runtime E2E, packaged build | PASS (39/39) |
| UI/UX and responsive layout | PASS |
| Loading animations | PASS |
| Image support and image → PDF | PASS |
| Structural editing, export, save | PASS |
| Security invariants | PASS |
| In-app update (logic) | PASS |
| In-app update (live release) | NOT TESTED |
| Windows Explorer right-click menu | PASS (verbs, multi-file, cleanup) |
| NSIS installer build | PASS (installed + uninstalled in temp) |
| Accessibility audit | NOT TESTED |
| Performance profiling | NOT TESTED |

**Recommendation:** the portable, packaged and NSIS-installed builds are
functionally verified, including the Windows Explorer right-click menu for
opening, converting and combining multiple files, and the right-click entries
are removed on uninstall. The live auto-update path, a Windows 11 top-level
context menu, an accessibility audit and performance profiling remain untested;
a real release is still required before any distribution decision.
Nothing has been committed, pushed or published; that still requires explicit
approval.
