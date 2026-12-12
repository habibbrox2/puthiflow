# PuthiFlow

> **Your Documents. Your Flow.**

A secure, lightweight Electron PDF reader application with modern Bengali-inspired branding.

![PuthiFlow banner](assets/brand/puthiflow-banner.svg)

---

## 📖 Overview

PuthiFlow is a desktop PDF viewer built with Electron, React, and pdfjs-dist. It features a clean, Adobe Reader-inspired interface with secure IPC architecture, Bengali cultural branding, and essential PDF viewing tools.

**Project Name:** PuthiFlow (পুথি = "book/document" in Bengali + Flow)

**Tagline:** "Your Documents. Your Flow."

---

## ✨ Features

| Feature | Description |
|---------|-------------|
| 🔒 **Secure IPC** | ContextBridge API with contextIsolation + nodeIntegration: false |
| 📄 **PDF Viewing** | Render PDFs using pdfjs-dist v4 |
| 🔍 **Zoom Controls** | Zoom in/out, fit to width |
| 🔄 **Rotate Pages** | Rotate left/right (90° increments) |
| ⬇️ **Download** | Save rendered pages as images |
| 🖨️ **Print** | Print PDF documents |
| 🎨 **Modern UI** | Navy/Blue/Orange brand palette, sidebar navigation |
| 🪟 **Windows Installer** | NSIS installer with desktop & start menu shortcuts |

---

## 🎨 Brand assets

| Asset | File | Used for |
|-------|------|----------|
| Banner | `assets/brand/puthiflow-banner.svg` | README hero, release notes, store listing |
| Animated logo | `assets/brand/puthiflow-logo-animated.svg` | empty state, launch and help screens |
| Wordmark (light) | `assets/brand/puthiflow-logo.svg` | light surfaces |
| Wordmark (dark) | `assets/brand/puthiflow-logo-dark.svg` | dark surfaces |
| App mark | `assets/brand/puthiflow-mark.svg` | square placements, favicon |
| Windows icon | `assets/brand/puthiflow.ico` | app, installer, shortcuts |
| UI icons | `#pf-icon-sprite` in `src/index.html` | toolbar, sidebar, menus, editor tools |

<p align="center"><img src="assets/brand/puthiflow-logo-animated.svg" alt="PuthiFlow animated logo" width="440" /></p>

---

## 🛠️ Tech Stack

| Component | Version |
|-----------|---------|
| Electron | ^30.0.0 |
| React | ^18.2.0 |
| pdfjs-dist | ^4.0.378 |
| Electron Forge | 5.2.4 |
| ESLint | ^8.57.0 |
| Jest | ^29.7.0 |

---

## 🚀 Installation & Usage

### Development

```bash
# Clone the repository
git clone https://github.com/habibbrox2/puthiflow.git
cd puthiflow

# Install dependencies
npm install

# Start development mode
npm start
```

### Production Build (Windows)

```bash
# Build the NSIS installer
npm run dist

# Output: installer/PuthiFlow-Setup-1.0.0.exe
```

### Portable Build

```bash
# Build portable directory
npm run make

# Output: dist/PuthiFlow-win32-x64/PuthiFlow.exe
```

---

## 🏗️ Project Structure

```
puthiflow/
├── src/
│   ├── main.js              # Electron main process
│   ├── preload.js           # Secure preload script (contextBridge)
│   ├── renderer.js          # Renderer entry point
│   ├── index.html           # Main UI
│   └── components/
│       ├── PdfViewer.js     # PDF viewer component
│       └── Toolbar.js       # Toolbar component
├── assets/brand/
│   ├── puthiflow-mark.svg   # Brand mark icon
│   ├── puthiflow-logo.svg   # Brand logo
│   ├── puthiflow.ico        # Windows application icon
│   ├── icon-pngs/           # PNG icons (16-256px)
│   └── BRAND_GUIDELINES.md  # Brand specifications
├── tests/
│   ├── renderer.test.js
│   ├── mainProcess.test.js
│   └── PdfViewer.test.js
├── test.pdf                 # Test PDF document
├── package.json             # Project configuration
├── forge.config.js          # Electron Forge config
├── .eslintrc.json           # ESLint configuration
├── jest.config.js           # Jest configuration
├── PuthiFlow-Installer.nsi  # NSIS installer script
└── README.md
```

---

## 🔒 Security

PuthiFlow follows Electron security best practices:

- ✅ `contextIsolation: true` — Prevents renderer access to Node.js APIs
- ✅ `nodeIntegration: false` — Disables Node.js in renderer process
- ✅ `contextBridge.exposeInMainWorld` — Secure API exposure only
- ✅ IPC channel validation — Input sanitization on all messages
- ✅ File dialog handled in main process only

---

## 🧪 Testing

```bash
# Run all tests
npm test

# Run linter
npm run lint -- --fix
```

---

## 🤝 Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

---

## 📄 License

MIT License — see [LICENSE.md](LICENSE.md)

---

## 📊 Roadmap

- [x] Secure IPC architecture
- [x] PDF viewing with pdfjs-dist
- [x] Windows installer (NSIS)
- [ ] Page navigation thumbnails
- [ ] Dark mode / Night mode
- [ ] PDF annotations & highlights
- [ ] Multiple tab support
- [ ] macOS & Linux builds

---

**Made with ❤️ by PuthiFlow**
