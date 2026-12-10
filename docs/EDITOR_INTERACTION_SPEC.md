# PuthiFlow Editor — E0 Interaction & Technical Specification

> Status: E0 spike complete (this document + `src/editor-geometry.js` prototype +
> `scripts/make-editor-corpus.mjs`). No production editor wiring yet.
> Date: 2026-12-10 · Roadmap: `docs/PUTHIFLOW_REMEDIATION_AND_EDITOR_ROADMAP.md` §4–§7, §9 (E0)

## 1. Object model (target)

Every editable thing on a page is an **editor object** held in renderer state —
never an immediate permanent mutation from a click.

```text
EditorObject {
  id:          string        // stable, unique per document session
  type:         "text-annotation" | "image" | "signature" | "ink" | "highlight" | "stamp"
  pageIndex:    number
  rect:         PageRect      // src/editor-geometry.js: bottom-left origin, PDF points
  rotation:     number        // degrees, clockwise, object-local
  opacity:      number        // 0..1
  locked:       boolean
  zOrder:       number
  // type-specific payload:
  text?, fontFamily?, fontSize?, color?, align?     // text-annotation
  assetRef?                                          // image/signature bytes or data URL
  version:      number        // bumped per transaction (undo metadata)
}
```

Rules:

- Geometry is stored **only** in unrotated page coordinates. Pointer input is
  converted through the current pdf.js viewport transform (see §3).
- One user gesture = one undo step. Drags commit on pointer-up only.
- Deleting/document switch releases object URLs, bitmaps and listeners.

## 2. Image insertion UX (E1 acceptance baseline)

1. Choose/paste/drop an image → an `image` editor object is created on the
   active page **and immediately selected** (no second click).
2. Selection shows outline + 8 resize handles + rotation handle.
3. Body drag = move; corner drag = resize; aspect locked by default
   (explicit unlock in properties); rotation handle rotates about center.
4. Properties panel: X/Y, width/height (page points), rotation, opacity,
   lock, layer order, duplicate, delete.
5. Escape cancels an active transform/insertion; Delete/Backspace deletes the
   selection (never while typing in a field).
6. Undo/redo cover add/move/resize/rotate/delete/duplicate/style changes.

### Persistence decision (prototype in E1, criteria fixed here)

| Option | Editable after reopen? | Notes |
|---|---|---|
| A. pdf.js stamp annotation editor (documented API) | Yes — annotation persists in the file | Preferred if the vendored 4.10 editor can be driven programmatically for chosen files (not only paste). Prototype first. |
| B. Custom overlay objects, flattened on save via pdf-lib | **No** — image becomes page content | Full control of handles; must be documented honestly as “editable until save”. Fallback if A proves impractical. |

Acceptance either way: save → close → reopen renders identically; the UI labels
editability exactly as proven by that round-trip test, never ahead of it.

## 3. Coordinate system (`src/editor-geometry.js`, tested)

- Page space: PDF points, origin **bottom-left**, unrotated page size.
- Viewport space: CSS px, origin top-left of the page element (what pointer
  events and pdf.js `PageViewport` use), at current scale + rotation.
- `pageToViewportPoint` / `viewportToPagePoint` are exact inverses for
  rotations 0/90/180/270 at any scale (23 unit tests, incl. rect round-trips).
- `resizeRect` (8 handles, aspect lock, min size, page clamp), `moveRect`,
  `clampRectToPage`, `rotatePointAroundCenter` cover E1 interactions.
- E1 wiring duty: derive the view from pdf.js (`getViewport({scale, rotation})`
  + page element offset/scroll) and add a DOM-level round-trip E2E at
  50/100/200% × 0/90/180/270° before claiming pointer accuracy.

## 4. Pointer & keyboard map (target)

| Input | Behavior |
|---|---|
| Pointer down on body | Select + begin drag (`setPointerCapture`) |
| Pointer down on handle | Begin resize/rotate transform |
| Pointer capture lost / blur / Escape / doc switch | End or cancel transform safely |
| Shift during resize | Toggle aspect-lock override for that gesture |
| Arrow keys | Nudge 1 pt; Shift+Arrow 10 pt |
| Ctrl/Cmd+Z / Ctrl+Shift+Z | Undo / redo |
| Ctrl/Cmd+D | Duplicate selection |
| Delete/Backspace | Delete selection (suppressed while typing) |
| Tab / Shift+Tab | Cycle objects → handles → properties (accessible order) |

## 5. Undo/redo model (target)

Command layer (`AddObject`, `DeleteObject`, `MoveObject`, `ResizeObject`,
`RotateObject`, `UpdateText`, `UpdateStyle`, `ReorderObject`, structural page
ops). Bounded history; image bytes referenced, not copied per step. Successful
save sets the checkpoint; failed/cancelled save keeps `dirty`. Document
switch/close clears history.

## 6. Existing-text strategy (from roadmap §5, corpus-mapped)

- **Mode A** — PuthiFlow-created free-text annotations: edit via pdf.js editor
  lifecycle. Always in scope (E2).
- **Mode B** — controlled replacement of existing page text: only for corpus
  classes the chosen backend proves (see backend evaluation). Unsupported
  selections stay read-only with a clear reason.
- **Mode C** — image-only/scanned pages: report “no selectable text”; OCR only
  as a separately approved feature.
- Visual cover-up, if ever offered, is labelled exactly that — never “redact”.

Corpus (`test-artifacts/editor-corpus/`, regenerated by
`scripts/make-editor-corpus.mjs`, manifest included): simple text, multi-column,
rotated text (90°/45°), page-rotated, image-only, mixed, blank, A3.
**Deferred fixtures:** Bangla Unicode and Bijoy text-layer PDFs — faithful
generation needs an embedded-font pipeline (fontkit absent from repo; verified
that a naive Pillow/Nirmala raster misrenders conjuncts, so no misleading
fixture was shipped). The E3 spike owns closing this gap.

## 7. Test matrix (E0 → E1 entry criteria)

- Unit: geometry round-trips (done, 23 tests), resize/aspect/clamp (done),
  object-model validation, undo ordering, serialization faults.
- Integration: pdf.js stamp-editor lifecycle (E1 prototype), save/reopen
  round-trip with pixel+extraction comparison, doc-switch mid-drag.
- E2E: insert→selected immediately→drag/resize/rotate/duplicate/delete→
  undo/redo at 50/100/200% × 0/90/180/270°→save/reopen compare; regression:
  existing 49-check packaged suite stays green.

## 8. E0 exit gate

- [x] Interaction spec (this document)
- [x] Synthetic corpus generated + reload-verified (Bangla/Bijoy deferred with reasons)
- [x] Coordinate prototype + round-trip tests
- [x] Text-backend evaluation (`docs/EDITOR_TEXT_BACKEND_EVALUATION.md`)
- [ ] **Review gate:** approve §2 persistence direction + backend licensing posture
      before E1 starts. No unresolved architecture blocker may remain unexplained.
