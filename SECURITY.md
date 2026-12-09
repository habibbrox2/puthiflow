# Security Policy

## Supported Versions

| Version | Supported          |
| ------- | ------------------ |
| 1.0.x   | :white_check_mark: |

## Reporting a Vulnerability

If you discover a security vulnerability in PuthiFlow, please report it responsibly.

**Do not open a public issue for security vulnerabilities.**

Instead, please email: **contact@puthiflow.app**

Include:
- Description of the vulnerability
- Steps to reproduce
- Potential impact
- Suggested fix (if any)

We will acknowledge receipt within 48 hours and provide a timeline for a fix.

## Security Practices

PuthiFlow follows Electron security best practices:

- `contextIsolation: true` enabled
- `nodeIntegration: false` in renderer
- Minimal API exposure via `contextBridge`
- IPC input validation
- File dialogs handled in main process only
- No remote content loaded in renderer
- Local assets only (no external scripts)

## Dependency Security

- Run `npm audit` regularly
- Keep Electron and dependencies updated
- Review dependency changes before merging
