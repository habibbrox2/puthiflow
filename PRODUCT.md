# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Electron + React + pdf.js + pdf-lib

## Users

Primary users: professionals and general users who need to view, edit, and manage PDF documents on Windows. This includes students, office workers, and anyone requiring PDF manipulation capabilities.

Secondary audiences: Developers integrating PDF viewing/editing, and organizations requiring custom PDF workflows.

## Product Purpose

PuthiFlow is a secure, lightweight PDF reader and editor for Windows that enables users to view, annotate, fill forms, OCR scanned documents, and perform structural edits (merge, insert, replace, delete, rotate pages). It serves as a tool for managing PDF documents without leaving the native desktop environment.

## Positioning

A lightweight, secure PDF viewer/editor that balances comprehensive editing features with performance and safety. Unlike heavyweight PDF suites, PuthiFlow focuses on essential PDF operations with a clean interface, native Windows integration, and sandboxed execution. It differentiates from browser-based PDF tools by operating entirely offline on the user's machine.

## Operating Context

- Windows desktop application built with Electron
- Users open PDFs from local file system, file picker, or command line
- Supports both text-based and scanned (image) PDFs
- Form filling and OCR for scanned documents
- Page-level editing operations (merge, insert, replace, delete, rotate)
- Image and signature stamps for annotations
- Export capabilities (PNG images, form data JSON)

## Capabilities and Constraints

**Capabilities:**
- PDF viewing with zoom, navigation, and page thumbnail sidebar
- Text selection and search within PDFs
- Form field detection and filling (including Bijoy/Bangla Unicode support)
- OCR via Tesseract.js for scanned PDFs making them searchable
- Structural editing: merge multiple PDFs, insert/replace/delete pages
- Page rotation (90° increments)
- Image and signature stamp placement with move/resize/rotate
- Export individual pages as PNG images
- Export form field values as JSON
- Font support for Unicode and Bijoy (Bangla) typing
- Dark/light mode support via Electron

**Constraints:**
- Electron sandbox security model
- PDF.js version limitations (no native underline/strikeout editor types in v4)
- Memory constraints for large PDFs (>300 pages bulk operations limited)
- Asynchronous OCR dependent on Tesseract.js language packs
- File system access via Electron APIs only
- No web-based collaboration or cloud storage integration

## Brand Commitments

- Product name: PuthiFlow
- Secure by design - no external cloud transmission without user action
- Lightweight footprint - fast startup, reasonable memory usage
- Native Windows look and feel
- Support for Bangla/Unicode text encoding
- BRAND_GUIDELINES.md referenced in installer

## Evidence on Hand

- Source code in `src/` directory (Electron + React)
- Brand assets in `assets/brand/`
- Installer script: `PuthiFlow-Installer.nsi`
- Sample PDF: `test.pdf` (fallback sample for the app and `scripts/make-sample-pdf.mjs`)
- Package configuration: `package.json`, `forge.config.js`
- Test artifacts: `test-artifacts/`
- Build configuration: `build/`

## Product Principles

1. Security first - sandboxed execution, no silent external calls
2. Lightweight - start fast, use resources efficiently
3. Feature-complete for essential PDF tasks - view, annotate, edit, export
4. Bangla/Unicode support - inclusive for Bengali language users
5. Native Windows experience - feels like a desktop app, not Electron wrapper

## Accessibility & Inclusion

- Keyboard navigation support (Tab order, accelerator keys)
- High contrast aware UI
- Screen reader compatible labels and roles
- Color contrast ≥ 4.5:1 for body/placeholder text