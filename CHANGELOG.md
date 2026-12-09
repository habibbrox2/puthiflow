# Changelog

All notable changes to PuthiFlow will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
