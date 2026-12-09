# PuthiFlow Editor — Existing-Text Backend Evaluation (E0)

> Status: E0 research only — **not an approval to adopt anything.**
> Date: 2026-12-10 · Roadmap: `docs/PUTHIFLOW_REMEDIATION_AND_EDITOR_ROADMAP.md` §5.4, §9 (E3/E4)
>
> Evidence note: web search was unavailable this session (HTTP 402) and npmjs
> returned 403. License/maintenance facts below marked **verified** were read
> from the projects' own GitHub pages on 2026-12-10. Everything else is marked
> **UNVERIFIED** and must be re-checked before any adoption decision.

## Question

Which backend can (a) replace existing page text through the content stream
with correct rendering + extraction, and (b) securely redact text so it is no
longer extractable/searchable — inside an MIT-licensed Electron app, with
Unicode/Bangla (incl. legacy Bijoy) support?

## Candidates

### pdf-lib (vendored 1.17.1, already in app)

- Drawing/embedding/merging: yes (used today in `src/pdf-ops.js`).
- Existing-text replacement / redaction API: **none.** It can draw new text and
  exposes low-level content-stream operators, but safely rewriting arbitrary
  positioned glyph runs (subset fonts, ligatures, ToUnicode maps) is out of scope.
- Custom font embedding (needed for Bangla replacement rendering) requires a
  fontkit parser registered via `PDFDocument.registerFontkit(...)`; fontkit is
  **not present** in this repo (checked `node_modules`) — the E3 spike must
  evaluate adding it (license: **UNVERIFIED** this session).
- License: MIT upstream (**verify against the vendored copy** before redistribution).

### pdf.js (vendored 4.10.38, already in app)

- Renders, extracts text layer, and provides documented annotation editors
  (free-text, ink, highlight, stamp). Used today.
- Content-stream text replacement / secure redaction: **not supported** —
  PDF.js is a renderer + annotation engine, not a content rewriter.
- License: Apache-2.0/MPL family upstream (**UNVERIFIED** against vendored notices this session).

### MuPDF / mupdf.js (Artifex)

- License: **AGPL-3.0 verified** (GitHub mirror README fetched 2026-12-10:
  “free software … GNU Affero General Public License … version 3”; commercial
  licensing offered by Artifex). Actively maintained (13,206 commits on mirror).
- Capability: the C library is widely known for text extraction and redaction
  support (`applyRedactions` in newer bindings) — **JS/WASM binding surface
  UNVERIFIED** this session (npm registry fetch failed). Electron/WASM fit is
  plausible but unproven here.
- Blocker: AGPL-3.0 is incompatible with distributing PuthiFlow under MIT
  unless a commercial license is bought or the product license changes.
  This is a business decision, not an engineering one.

### pdfcpu (Go)

- License: **Apache-2.0 verified** (GitHub README fetched 2026-12-10). Actively
  maintained (1,310 commits, 8.9k stars). CLI + Go API, PDF 2.0-aware validation.
- Capability: its verified command table (validate/merge/extract/encrypt/
  annotations/fonts/…) contains **no redact and no text-replacement command**.
  Embedding it means shipping a Go sidecar binary for capabilities we mostly
  already have. **Not suitable for E3/E4 as-is.**

### qpdf (C++)

- License/capability: **UNVERIFIED** this session. Generally a structure/
  stream-preserving tool (object streams, linearization); no high-level
  text-replacement/redaction API is known. Treat as plumbing, not an editor backend.

### iText (Java)

- JVM-based; AGPL/commercial dual licensing (**UNVERIFIED** details). Wrong
  runtime for Electron without a server/sidecar. Exclude unless a backend
  service architecture is separately approved.

### Apryze / PDFTron (commercial SDK)

- Capability: vendor-claimed full editing + redaction + Electron support —
  **all UNVERIFIED** this session (no vendor page fetched). Highest capability
  ceiling, recurring license cost. Evaluated only if the gate approves spending.

## Recommendation

1. **E3 (controlled text replacement) is gated on two spike outcomes:**
   a font-embedding pipeline (fontkit-class) that can (i) generate the deferred
   Bangla/Bijoy corpus fixtures and (ii) render replacement text with correct
   shaping; **and** a licensing decision (MuPDF commercial, Apryze, or
   “no backend — Mode A only”).
2. **E4 (secure redaction) must not ship as “redact”** on pdf-lib/pdf.js
   overlays. Without a proven content-removal backend it stays deferred;
   any visual cover-up is labelled “cover up (not secure deletion)”.
3. **Fallback if no backend is approved:** ship E1/E2 (object editing +
   annotation lifecycle). Existing page text remains selectable/searchable/
   highlightable (read-only), with explicit unsupported messaging in the
   editor — which is the roadmap's required safe failure mode.

## Verification checklist before any adoption

- [ ] License text fetched from the vendor/upstream and cleared against MIT distribution.
- [ ] Disposable PoC on synthetic corpus (`test-artifacts/editor-corpus/` + future Bangla fixtures): render, extract, search after edit/redact.
- [ ] Bangla Unicode shaping + Bijoy legacy rendering compared visually (not just extraction).
- [ ] Font subsetting/embedding behavior for replacement text; overflow warnings.
- [ ] Bundle size, startup cost, Electron packaging (asar/sandbox) impact measured.
- [ ] Maintenance/security track record reviewed (release cadence, CVE handling).
- [ ] Exit plan if the backend is dropped (output files must remain valid PDFs).
