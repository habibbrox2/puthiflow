# Contributing to PuthiFlow

Thank you for your interest in contributing to PuthiFlow! This document outlines the guidelines for contributing to the project.

---

## 📋 Table of Contents

1. [Code of Conduct](#code-of-conduct)
2. [How to Contribute](#how-to-contribute)
3. [Development Setup](#development-setup)
4. [Code Style](#code-style)
5. [Commit Message Conventions](#commit-message-conventions)
6. [Pull Request Process](#pull-request-process)
7. [Testing](#testing)
8. [Reporting Issues](#reporting-issues)

---

## 📜 Code of Conduct

By participating in this project, you agree to abide by our Code of Conduct. Be respectful, inclusive, and professional in all interactions.

---

## 🚀 How to Contribute

1. **Fork** the repository on GitHub
2. **Clone** your fork locally
3. **Create** a feature branch: `git checkout -b feature/your-feature-name`
4. **Make** your changes
5. **Test** your changes: `npm test`
6. **Lint** your changes: `npm run lint -- --fix`
7. **Commit** your changes following our commit conventions
8. **Push** to your fork: `git push origin feature/your-feature-name`
9. **Open** a Pull Request against the `main` branch

---

## 🛠️ Development Setup

```bash
# Clone your fork
git clone https://github.com/YOUR_USERNAME/puthiflow.git
cd puthiflow

# Install dependencies
npm install

# Start development server
npm start

# Run tests
npm test

# Run linter
npm run lint -- --fix
```

### Prerequisites

- Node.js v24.x or later
- npm v11.x or later
- Git

---

## 📝 Code Style

PuthiFlow uses ESLint for code style enforcement. Key rules:

- **Quotes:** Double quotes (`"`)
- **Semicolons:** Required (`always`)
- **Equality:** Strict equality (`===`, `!==`)
- **Console:** Allowed as warnings
- **Unused vars:** Allowed as warnings

Run the linter before submitting:

```bash
npm run lint -- --fix
```

---

## 💬 Commit Message Conventions

We follow [Conventional Commits](https://www.conventionalcommits.org/):

```
<type>: <description>

[optional body]
[optional footer]
```

### Types

| Type | Description |
|------|-------------|
| `feat` | A new feature |
| `fix` | A bug fix |
| `docs` | Documentation changes |
| `style` | Formatting, missing semicolons, etc. |
| `refactor` | Code change that neither fixes a bug nor adds a feature |
| `test` | Adding or correcting tests |
| `chore` | Changes to build process, tools, etc. |

### Examples

```
feat: add PDF zoom in/out controls
fix: resolve blank screen on app launch
docs: update README with installation steps
style: fix semicolons in preload.js
```

---

## 🔀 Pull Request Process

1. Ensure your branch is up-to-date with `main`
2. Run all tests: `npm test`
3. Run linter: `npm run lint -- --fix`
4. Open a PR from your feature branch to `main`
5. Provide a clear description of changes
5. Request review from project maintainers
6. Address any review feedback
7. Once approved, your PR will be merged

### PR Checklist

- [ ] Tests pass (`npm test`)
- [ ] Linter passes (`npm run lint`)
- [ ] Code follows commit conventions
- [ ] Documentation updated (if applicable)
- [ ] No `node_modules/` or build artifacts included

---

## 🧪 Testing

PuthiFlow uses Jest for testing. Run tests with:

```bash
# All tests
npm test

# Specific test file
npm test -- tests/renderer.test.js
```

### Test Coverage

| Test File | Purpose |
|-----------|---------|
| `tests/renderer.test.js` | Renderer process & API validation |
| `tests/mainProcess.test.js` | Main process IPC handlers |
| `tests/PdfViewer.test.js` | PDF viewer component |

---

## 🐛 Reporting Issues

When reporting bugs, please include:

1. **Operating System** (Windows 10/11, macOS, Linux)
2. **PuthiFlow Version** (from `package.json` or Help > About)
3. **Steps to Reproduce** (numbered list)
4. **Expected Behavior**
5. **Actual Behavior**
6. **Screenshots** (if applicable)
7. **Error Logs** (from Developer Console)

Open an issue at: https://github.com/habibbrox2/puthiflow/issues

---

## 📬 Contact

- **Repository:** https://github.com/habibbrox2/puthiflow
- **Issues:** https://github.com/habibbrox2/puthiflow/issues
- **Email:** contact@puthiflow.app

---

Thank you for contributing to PuthiFlow! 🎉
