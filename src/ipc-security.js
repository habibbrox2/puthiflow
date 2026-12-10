/**
 * IPC security helpers for the main process.
 *
 * The renderer is sandboxed with context isolation, but defense in depth still
 * matters: a PDF is untrusted input, so if the renderer is ever compromised we
 * do not want it to reach privileged IPC, read arbitrary files or navigate the
 * window to another local document that would inherit the preload bridge.
 *
 * Everything here is pure and injectable, so the rules can be unit tested
 * without launching Electron.
 */

const path = require("path");
const { fileURLToPath, pathToFileURL } = require("url");

const IS_WINDOWS = process.platform === "win32";

/** Normalizes a path for comparison (Windows file systems are case-insensitive). */
function pathKey(filePath) {
  const resolved = path.resolve(String(filePath));
  return IS_WINDOWS ? resolved.toLowerCase() : resolved;
}

function samePath(a, b) {
  return pathKey(a) === pathKey(b);
}

/**
 * Resolves a `file:` URL to an absolute path.
 * Returns null for every other scheme (http, https, blob, data, javascript...).
 */
function fileUrlToPath(url) {
  if (typeof url !== "string" || !/^file:/i.test(url)) return null;
  try {
    return path.resolve(fileURLToPath(url));
  } catch (_) {
    return null;
  }
}

/**
 * True only when the IPC event comes from the application's own document.
 *
 * Electron always supplies `senderFrame` for renderer IPC; a missing frame is
 * treated as untrusted (fail closed).
 */
function isTrustedSender(event, entryFile) {
  const frame = event && event.senderFrame;
  if (!frame || typeof frame.url !== "string") return false;
  const senderPath = fileUrlToPath(frame.url);
  if (!senderPath) return false;
  return samePath(senderPath, entryFile);
}

/**
 * Navigation policy: the window may only stay on the exact application entry
 * document. Any other file:// URL (a downloaded HTML file, another app's page)
 * is refused, because it would otherwise inherit the preload bridge.
 */
function isAllowedNavigation(targetUrl, entryFile) {
  const targetPath = fileUrlToPath(targetUrl);
  if (!targetPath) return false;
  return samePath(targetPath, entryFile);
}

/**
 * Allowlist of paths the user (or the OS) explicitly handed to this process.
 *
 * Reads are authorized per file; writes are authorized per destination folder.
 * A compromised renderer can only ask for paths that already passed through a
 * dialog or a launch argument.
 */
function createPathAuthorizer() {
  const allowed = new Set();
  return {
    allow(filePath) {
      if (typeof filePath === "string" && filePath.trim() !== "") {
        allowed.add(pathKey(filePath));
      }
    },
    isAllowed(filePath) {
      return typeof filePath === "string" && allowed.has(pathKey(filePath));
    },
    clear() {
      allowed.clear();
    },
    get size() {
      return allowed.size;
    },
  };
}

function entryUrl(entryFile) {
  return pathToFileURL(path.resolve(entryFile)).href;
}

module.exports = {
  createPathAuthorizer,
  entryUrl,
  fileUrlToPath,
  isAllowedNavigation,
  isTrustedSender,
  pathKey,
  samePath,
};
