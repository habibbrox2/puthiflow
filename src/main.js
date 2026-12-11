const { app, BrowserWindow, ipcMain, dialog, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const { execFileSync } = require("child_process");
const {
  createPathAuthorizer,
  isAllowedNavigation,
  isTrustedSender,
} = require("./ipc-security");
const { areUpdatesDisabled, createUpdater } = require("./updater");
const {
  SHELL_VERBS,
  buildPlan,
  applyPlan,
  removePlan,
  planMatches,
  isSupported: isShellSupported,
} = require("./shell-integration");

const APP_ID = "com.puthiflow.app";
const MAX_PDF_BYTES = 512 * 1024 * 1024; // 512 MB guard against runaway reads
const MAX_IMAGE_BYTES = 64 * 1024 * 1024; // 64 MB per exported/stamped image
const MAX_EXPORT_PAGES = 500; // guard for "export every page as PNG"
const ALLOWED_DIALOG_PROPERTIES = new Set([
  "openFile",
  "multiSelections",
  "openDirectory",
  "createDirectory",
]);
// The formats people actually receive: phone photos (JPG/PNG), WhatsApp/Imo
// images and stickers (WebP), plus GIF/BMP/AVIF forwards.
const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "jfif", "webp", "gif", "bmp", "avif"];
const IMAGE_EXTENSION_SET = new Set(IMAGE_EXTENSIONS);
const PRELOAD_FILE = path.join(__dirname, "preload.js");
const INDEX_FILE = path.join(__dirname, "index.html");
const SAMPLE_PDF_CANDIDATES = [
  path.join(__dirname, "..", "assets", "sample", "sample.pdf"),
  path.join(__dirname, "..", "test.pdf"),
];

/** Files the user or the OS explicitly handed over; only these can be read. */
const authorizedReads = createPathAuthorizer();
/** Folders the user picked in a dialog; only these can receive exported images. */
const authorizedFolders = createPathAuthorizer();

/**
 * Every IPC channel must come from the app's own renderer document. A missing
 * or foreign sender frame is refused before the handler runs (fail closed).
 */
function assertTrustedSender(event) {
  if (!isTrustedSender(event, INDEX_FILE)) {
    throw new Error("IPC request from an untrusted frame.");
  }
}

/** `ipcMain.handle` with sender validation applied to every channel. */
function handleIpc(channel, listener) {
  ipcMain.handle(channel, async (event, ...args) => {
    assertTrustedSender(event);
    return listener(event, ...args);
  });
}

// The updater registers its own channels; give it the guarded registrar too.
const guardedIpcMain = { handle: handleIpc };


let mainWindow = null;
/** Files handed over by Windows (Explorer verbs, "Open with", a second launch). */
let pendingLaunch = null;
let launchTimer = null;
/** The renderer pulls the pending launch on startup, which doubles as a ready signal. */
let rendererReady = false;
const LAUNCH_BATCH_MS = 350;

function loadAutoUpdater() {
  try {
    // electron-updater is only meaningful in an installed build; requiring it
    // lazily keeps development runs and tests independent of it.
    return require("electron-updater").autoUpdater;
  } catch (err) {
    console.warn("Auto updater is unavailable:", err && err.message);
    return null;
  }
}

const updatesDisabledByFlag = areUpdatesDisabled(process.argv);
const updater = createUpdater({
  app,
  autoUpdater:
    app.isPackaged && !updatesDisabledByFlag ? loadAutoUpdater() : null,
  ipcMain: guardedIpcMain,
  getWindow: () => mainWindow,
  isPackaged: Boolean(app.isPackaged) && !updatesDisabledByFlag,
  autoCheck: true,
});

function getIconPath() {
  const ico = path.join(__dirname, "..", "assets", "brand", "puthiflow.ico");
  const svg = path.join(__dirname, "..", "assets", "brand", "puthiflow-mark.svg");
  if (fs.existsSync(ico)) return ico;
  return svg;
}

function isPdfPath(filePath) {
  return typeof filePath === "string" && /\.pdf$/i.test(filePath.trim());
}

/**
 * Validates and resolves a user/OS supplied path before any disk read.
 * Throws a user-readable error for every rejection branch.
 */
function resolvePdfPath(filePath) {
  if (typeof filePath !== "string" || filePath.trim() === "") {
    throw new Error("Invalid file path.");
  }
  if (!isPdfPath(filePath)) {
    throw new Error("Only .pdf files can be opened.");
  }
  const resolved = path.resolve(filePath.trim());
  let stat;
  try {
    stat = fs.statSync(resolved);
  } catch (_) {
    throw new Error("File not found.");
  }
  if (!stat.isFile()) throw new Error("Path is not a file.");
  if (stat.size === 0) throw new Error("File is empty.");
  if (stat.size > MAX_PDF_BYTES) throw new Error("File is too large to open.");
  return resolved;
}

function readPdfFile(filePath) {
  const resolved = resolvePdfPath(filePath);
  const data = fs.readFileSync(resolved);
  return {
    buffer: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    name: path.basename(resolved),
    path: resolved,
    size: data.byteLength,
  };
}

function isImagePath(filePath) {
  if (typeof filePath !== "string") return false;
  const extension = path.extname(filePath.trim()).replace(/^\./, "").toLowerCase();
  return IMAGE_EXTENSION_SET.has(extension);
}

/**
 * Same contract as resolvePdfPath, but for the image formats the app accepts.
 * Images are only ever read and decoded; nothing is executed or written back.
 */
function resolveImagePath(filePath) {
  if (typeof filePath !== "string" || filePath.trim() === "") {
    throw new Error("Invalid image path.");
  }
  if (!isImagePath(filePath)) {
    throw new Error("Only PNG, JPEG, WebP, GIF, BMP or AVIF images can be opened.");
  }
  const resolved = path.resolve(filePath.trim());
  let stat;
  try {
    stat = fs.statSync(resolved);
  } catch (_) {
    throw new Error("Image not found.");
  }
  if (!stat.isFile()) throw new Error("Path is not a file.");
  if (stat.size === 0) throw new Error("Image file is empty.");
  if (stat.size > MAX_IMAGE_BYTES) throw new Error("Image is too large to open.");
  return resolved;
}

function readImageFile(filePath) {
  const resolved = resolveImagePath(filePath);
  const data = fs.readFileSync(resolved);
  return {
    buffer: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    name: path.basename(resolved),
    path: resolved,
    size: data.byteLength,
  };
}

function getSamplePdfPath() {
  for (const candidate of SAMPLE_PDF_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

const LAUNCH_MODES = new Map([
  ["--open", "open"],
  ["--convert-images", "convert"],
  ["--combine-pdf", "combine"],
]);

/**
 * Reads the files and the requested action out of a command line.
 *
 * Explorer passes every selected file as its own argument, so this returns a
 * list rather than a single path.
 */
function parseLaunchArgs(argv) {
  const files = [];
  let mode = "open";
  if (!argv || argv.length < 2) return { files, mode };

  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg) continue;
    if (arg.startsWith("-")) {
      const requested = LAUNCH_MODES.get(arg);
      if (requested && requested !== "open") mode = requested;
      continue;
    }
    // Images are accepted too: the renderer converts them into a PDF.
    if (!isPdfPath(arg) && !isImagePath(arg)) continue;
    try {
      if (!fs.existsSync(arg)) continue;
      const resolved = path.resolve(arg);
      // The OS handed this path to us, so the renderer may read it.
      authorizedReads.allow(resolved);
      if (!files.includes(resolved)) files.push(resolved);
    } catch (_) {
      /* unreadable path: ignore this argument */
    }
  }
  return { files, mode };
}

function getPdfFromArgs(argv) {
  const { files } = parseLaunchArgs(argv);
  return files.length ? files[0] : null;
}

function focusMainWindow() {
  if (!mainWindow) return;
  if (typeof mainWindow.isMinimized === "function" && mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.focus();
}

function mergeLaunch(current, incoming) {
  const files = Array.from(
    new Set([...(current ? current.files : []), ...incoming.files])
  );
  const mode =
    incoming.mode && incoming.mode !== "open"
      ? incoming.mode
      : (current && current.mode) || incoming.mode || "open";
  return { files, mode };
}

/**
 * Explorer may start one process per selected file (the "Document" selection
 * model). Waiting a moment folds those into a single batch, so selecting 10
 * photos still produces one PDF instead of ten documents.
 */
function queueLaunch(launch) {
  if (!launch || !Array.isArray(launch.files) || !launch.files.length) return;
  pendingLaunch = mergeLaunch(pendingLaunch, launch);
  if (launchTimer) clearTimeout(launchTimer);
  launchTimer = setTimeout(() => {
    launchTimer = null;
    flushLaunch();
  }, LAUNCH_BATCH_MS);
  if (typeof launchTimer.unref === "function") launchTimer.unref();
}

function flushLaunch() {
  const launch = pendingLaunch;
  pendingLaunch = null;
  if (!launch || !launch.files.length) return;

  const windowAlive =
    mainWindow &&
    !(typeof mainWindow.isDestroyed === "function" && mainWindow.isDestroyed());
  if (windowAlive && rendererReady) {
    focusMainWindow();
    mainWindow.webContents.send("puthiflow:open-files", launch);
    return;
  }
  // The renderer is not listening yet; it pulls this once it starts.
  pendingLaunch = launch;
  if (!mainWindow) createWindow();
}

/* ------------------------------------------------------------------ */
/* Windows Explorer integration                                        */
/* ------------------------------------------------------------------ */

function currentShellPlan() {
  return buildPlan({
    exePath: process.execPath,
    appPath: typeof app.getAppPath === "function" ? app.getAppPath() : __dirname,
    packaged: Boolean(app.isPackaged),
    extensions: IMAGE_EXTENSIONS,
  });
}

function shellMatches(plan) {
  try {
    return planMatches(plan, { execFileSync });
  } catch (_) {
    return false;
  }
}

function shellStatus() {
  if (!isShellSupported()) return { supported: false, enabled: false };
  return { supported: true, enabled: shellMatches(currentShellPlan()) };
}

function setShellIntegration(enabled) {
  if (!isShellSupported()) return { supported: false, enabled: false };
  const plan = currentShellPlan();
  try {
    if (enabled) applyPlan(plan, { execFileSync });
    else removePlan(plan, { execFileSync });
  } catch (err) {
    return {
      supported: true,
      enabled: shellMatches(plan),
      error: err && err.message ? err.message : String(err),
    };
  }
  return { supported: true, enabled: shellMatches(plan) };
}

/**
 * Installed builds register themselves on first launch, so the right-click menu
 * works without an installer step. Development runs only do it when asked.
 * `--unregister-shell` removes every verb again (used by uninstallers).
 * Returns true when the app should quit without opening a window.
 */
function initShellIntegration(argv) {
  if (!isShellSupported()) return false;
  const args = Array.isArray(argv) ? argv : [];

  if (args.includes("--unregister-shell")) {
    setShellIntegration(false);
    return true;
  }
  if (args.includes("--register-shell") || app.isPackaged) {
    if (!shellStatus().enabled) setShellIntegration(true);
  }
  return false;
}

/** Only the dialog options the app actually uses survive. */
function sanitizeDialogOptions(options) {
  const sanitized = {
    properties: ["openFile"],
    filters: [{ name: "PDF Files", extensions: ["pdf"] }],
  };
  if (!options || typeof options !== "object") return sanitized;

  if (Array.isArray(options.properties)) {
    const allowed = options.properties.filter((p) => ALLOWED_DIALOG_PROPERTIES.has(p));
    if (allowed.length) sanitized.properties = [...new Set(allowed)];
  }
  if (sanitized.properties.includes("openDirectory")) {
    // A folder picker does not accept file filters.
    delete sanitized.filters;
  }
  if (Array.isArray(options.filters)) {
    const filters = options.filters
      .filter(
        (f) =>
          f &&
          typeof f.name === "string" &&
          Array.isArray(f.extensions) &&
          f.extensions.every((e) => typeof e === "string" && /^[a-z0-9]+$/i.test(e))
      )
      .map((f) => ({ name: f.name.slice(0, 64), extensions: f.extensions.slice(0, 20) }));
    if (filters.length && sanitized.filters) sanitized.filters = filters;
  }
  return sanitized;
}

/** Turns a user-facing name into a safe, single-segment PNG file name. */
function normalizePngName(name, fallback = "page.png") {
  const raw = typeof name === "string" && name.trim() ? name : fallback;
  const base = [...path.basename(raw)]
    .filter((character) => character.codePointAt(0) >= 32)
    .join("")
    .replace(/[<>:"/\\|?*]/g, "-")
    .trim();
  const withExt = /\.png$/i.test(base) ? base : `${base || "page"}.png`;
  return withExt.slice(-120);
}

function isValidImageBytes(bytes) {
  if (!isValidPdfBytes(bytes)) return false;
  const length =
    bytes instanceof Uint8Array || bytes instanceof ArrayBuffer
      ? bytes.byteLength
      : bytes.length;
  return length <= MAX_IMAGE_BYTES;
}

function toBuffer(bytes) {
  if (bytes instanceof ArrayBuffer) return Buffer.from(new Uint8Array(bytes));
  return Buffer.from(bytes);
}

function isValidPdfBytes(bytes) {
  if (bytes instanceof Uint8Array) return bytes.byteLength > 0;
  if (bytes instanceof ArrayBuffer) return bytes.byteLength > 0;
  if (Array.isArray(bytes)) return bytes.length > 0;
  return false;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    title: "PuthiFlow",
    width: 1180,
    height: 800,
    minWidth: 900,
    minHeight: 640,
    icon: getIconPath(),
    backgroundColor: "#E9EDF2",
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: PRELOAD_FILE,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });

  mainWindow.once("ready-to-show", () => {
    if (!mainWindow) return;
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  // The renderer must never navigate away from the application document.
  // Navigating to another file:// page would keep the preload bridge and hand
  // its privileged API to that page, so only the exact entry file is allowed.
  const navigatePolicy = (event, url) => {
    if (isAllowedNavigation(url, INDEX_FILE)) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  };
  mainWindow.webContents.on("will-navigate", navigatePolicy);
  mainWindow.webContents.on("will-redirect", navigatePolicy);

  mainWindow.loadFile(INDEX_FILE);

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  return mainWindow;
}

handleIpc("puthiflow:open-file-dialog", async (event, options) => {
  const result = await dialog.showOpenDialog(
    mainWindow || undefined,
    sanitizeDialogOptions(options)
  );
  // Whatever the user picked in the dialog is now authorized for reading,
  // and (for folder picks) as an export destination.
  for (const pickedPath of result.filePaths || []) {
    authorizedReads.allow(pickedPath);
    authorizedFolders.allow(pickedPath);
  }
  return result;
});

handleIpc("puthiflow:read-file-buffer", async (event, filePath) => {
  const resolved = resolvePdfPath(filePath);
  if (!authorizedReads.isAllowed(resolved)) {
    throw new Error("File was not selected by the user.");
  }
  return readPdfFile(resolved);
});

handleIpc("puthiflow:read-image-buffer", async (event, filePath) => {
  const resolved = resolveImagePath(filePath);
  if (!authorizedReads.isAllowed(resolved)) {
    throw new Error("File was not selected by the user.");
  }
  return readImageFile(resolved);
});

handleIpc("puthiflow:save-pdf", async (event, payload) => {
  const { defaultPath, bytes } = payload || {};
  if (!isValidPdfBytes(bytes)) throw new Error("No valid PDF data supplied.");
  const result = await dialog.showSaveDialog(mainWindow || undefined, {
    title: "Save PDF",
    defaultPath: typeof defaultPath === "string" && defaultPath ? defaultPath : "document.pdf",
    filters: [{ name: "PDF Files", extensions: ["pdf"] }],
  });
  if (result.canceled || !result.filePath) return { canceled: true };
  const target = /\.pdf$/i.test(result.filePath) ? result.filePath : `${result.filePath}.pdf`;
  const buf = Buffer.from(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes);
  fs.writeFileSync(target, buf);
  return { canceled: false, filePath: target };
});

handleIpc("puthiflow:save-json", async (event, payload) => {
  const { defaultPath, text } = payload || {};
  if (typeof text !== "string" || text.length === 0) {
    throw new Error("No form data supplied.");
  }
  if (text.length > 5 * 1024 * 1024) {
    throw new Error("Form data is too large to export.");
  }
  const result = await dialog.showSaveDialog(mainWindow || undefined, {
    title: "Export form data",
    defaultPath:
      typeof defaultPath === "string" && defaultPath
        ? defaultPath
        : "form-data.json",
    filters: [{ name: "JSON Files", extensions: ["json"] }],
  });
  if (result.canceled || !result.filePath) return { canceled: true };
  const target = /\.json$/i.test(result.filePath) ? result.filePath : `${result.filePath}.json`;
  fs.writeFileSync(target, text, "utf8");
  return { canceled: false, filePath: target };
});

handleIpc("puthiflow:run-ocr", async (event, { bytes, langs = ["eng"] }) => {
  const { createWorker } = require("tesseract.js");
  const doc = await PDFDocument.load(bytes);
  const pageCount = doc.getPageCount();
  const worker = await createWorker(...langs);

  const results = [];
  for (let i = 1; i <= pageCount; i++) {
    const page = doc.getPage(i);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas context unavailable on page " + i);
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context, viewport }).promise;

    const { data } = await worker.recognize(
      canvas,
      {},
      { text: true, blocks: true }
    );

    let fullText = "";
    let bestConfidence = 0;
    if (data.blocks && data.blocks.length) {
      for (const block of data.blocks) {
        if (block.paragraphs) {
          for (const para of block.paragraphs) {
            if (para.lines) {
              for (const line of para.lines) {
                if (line.words) {
                  for (const word of line.words) {
                    fullText += word.text + " ";
                    if (word.confidence && word.confidence > bestConfidence) {
                      bestConfidence = word.confidence;
                    }
                  }
                }
                fullText += line.text && line.text !== "" ? line.text + " " : "";
              }
            }
            if (para.text && para.text !== "") {
              fullText += para.text + " ";
            }
          }
        }
        if (block.text && block.text !== "") {
          fullText += block.text + " ";
        }
      }
    }
    if (!fullText.trim()) fullText = data.text || "";

    results.push({
      page: i,
      ocrText: fullText.trim(),
      blocks: data.blocks || [],
      confidence: bestConfidence / 100,
    });
  }

  await worker.terminate();
  return results;
});

handleIpc("puthiflow:get-metadata", async (event) => {
  if (!state.pdfDoc) throw new Error("No document open.");
  const meta = await state.pdfDoc.getMetadata();
  return {
    title: meta.title || "",
    author: meta.author || "",
    subject: meta.subject || "",
    keywords: meta.keywords || "",
  };
});

handleIpc("puthiflow:set-metadata", async (event, { title, author, subject, keywords }) => {
  if (!state.pdfDoc) throw new Error("No document open.");
  const meta = await state.pdfDoc.getMetadata();
  if (title !== undefined) meta.title = title;
  if (author !== undefined) meta.author = author;
  if (subject !== undefined) meta.subject = subject;
  if (keywords !== undefined) meta.keywords = keywords;
  await state.pdfDoc.setMetadata(meta);
  return { success: true };
});

handleIpc("puthiflow:batch-combine", async (event, { filePaths }) => {
  if (!Array.isArray(filePaths) || !filePaths.length) throw new Error("No files selected.");
  const api = window.puthiflowApi;
  if (!api || !api.readFileBuffer) throw new Error("File access not available.");
  showBusy(`Combining ${filePaths.length} files.`);
  try {
    const parts = [];
    for (const fp of filePaths) {
      if (!/\.pdf$/i.test(fp)) continue;
      const data = await api.readFileBuffer(fp);
      parts.push(bytesFromIpc(data));
    }
    if (parts.length < 2) throw new Error("No valid PDFs selected.");
    const merged = parts.length === 1 ? parts[0] : await mergePdfs(parts[0], parts.slice(1));
    return { canceled: false, bytes: merged };
  } catch (err) {
    throw new Error("Batch combine failed: " + (err && err.message ? err.message : err));
  } finally {
    hideBusy();
  }
});

handleIpc("puthiflow:batch-convert-images", async (event, { filePaths, targetFolder }) => {
  if (!Array.isArray(filePaths) || !filePaths.length) throw new Error("No files selected.");
  const api = window.puthiflowApi;
  if (!api || !api.readImageBuffer) throw new Error("Image access not available.");
  showBusy(`Converting ${filePaths.length} images.`);
  try {
    const entries = [];
    for (const fp of filePaths) {
      if (!IMAGE_FILE_RE.test(fp)) continue;
      const data = await api.readImageBuffer(fp);
      const name = (data && data.name) || fp.split(/[\\/]/).pop();
      entries.push(await prepareImageEntry(bytesFromIpc(data), name));
    }
    if (!entries.length) throw new Error("No supported images selected.");
    const pdfBytes = await imagesToPdf(entries);
    return { canceled: false, bytes: pdfBytes, folder: targetFolder };
  } catch (err) {
    throw new Error("Batch convert failed: " + (err && err.message ? err.message : err));
  } finally {
    hideBusy();
  }
});

// The renderer pulls the OS-supplied launch once its listeners exist, which
// removes the ready-to-show / module-load race that silently dropped the file.
handleIpc("puthiflow:get-pending-file", async () => {
  rendererReady = true;
  const launch = pendingLaunch;
  pendingLaunch = null;
  return launch;
});

handleIpc("puthiflow:shell-status", async () => shellStatus());

handleIpc("puthiflow:shell-set", async (event, enabled) => {
  if (typeof enabled !== "boolean") {
    throw new Error("Invalid shell integration request.");
  }
  return setShellIntegration(enabled);
});

handleIpc("puthiflow:choose-directory", async () => {
  const result = await dialog.showOpenDialog(mainWindow || undefined, {
    title: "Choose a folder for the images",
    properties: ["openDirectory", "createDirectory"],
  });
  if (result.canceled || !result.filePaths || !result.filePaths[0]) {
    return { canceled: true, folder: null };
  }
  authorizedFolders.allow(result.filePaths[0]);
  return { canceled: false, folder: result.filePaths[0] };
});

handleIpc("puthiflow:save-image", async (event, payload) => {
  const { defaultPath, bytes } = payload || {};
  if (!isValidImageBytes(bytes)) throw new Error("No valid image data supplied.");
  const result = await dialog.showSaveDialog(mainWindow || undefined, {
    title: "Export page as PNG",
    defaultPath: normalizePngName(defaultPath),
    filters: [{ name: "PNG Image", extensions: ["png"] }],
  });
  if (result.canceled || !result.filePath) return { canceled: true };
  const target = /\.png$/i.test(result.filePath)
    ? result.filePath
    : `${result.filePath}.png`;
  fs.writeFileSync(target, toBuffer(bytes));
  return { canceled: false, filePath: target };
});

handleIpc("puthiflow:save-images", async (event, payload) => {
  const { folder, images } = payload || {};
  if (typeof folder !== "string" || !path.isAbsolute(folder)) {
    throw new Error("Invalid destination folder.");
  }
  let stat;
  try {
    stat = fs.statSync(folder);
  } catch (_) {
    throw new Error("Destination folder does not exist.");
  }
  if (!stat.isDirectory()) throw new Error("Destination is not a folder.");
  // The folder must have come from a dialog; a renderer cannot invent one.
  if (!authorizedFolders.isAllowed(folder)) {
    throw new Error("Folder was not selected by the user.");
  }
  if (!Array.isArray(images) || images.length === 0) {
    throw new Error("No images to export.");
  }
  if (images.length > MAX_EXPORT_PAGES) {
    throw new Error(`Too many pages to export at once (limit ${MAX_EXPORT_PAGES}).`);
  }

  const written = [];
  for (const image of images) {
    if (!image || !isValidImageBytes(image.bytes)) {
      throw new Error("Invalid image data in export batch.");
    }
    const target = path.join(folder, normalizePngName(image.name));
    fs.writeFileSync(target, toBuffer(image.bytes));
    written.push(target);
  }
  return { canceled: false, folder, files: written };
});

handleIpc("puthiflow:get-sample-pdf", async () => {
  const samplePath = getSamplePdfPath();
  if (!samplePath) throw new Error("Sample PDF is not available.");
  // Bundled content is trusted by construction; authorize it explicitly.
  authorizedReads.allow(samplePath);
  return readPdfFile(samplePath);
});

if (process.platform === "win32") {
  app.setAppUserModelId(APP_ID);
}

const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on("second-instance", (event, commandLine) => {
    const launch = parseLaunchArgs(commandLine);
    focusMainWindow();
    if (launch.files.length) {
      queueLaunch(launch);
    } else if (!mainWindow) {
      createWindow();
    }
  });

  app.whenReady().then(() => {
    if (initShellIntegration(process.argv)) {
      app.quit();
      return;
    }

    const launch = parseLaunchArgs(process.argv);
    if (launch.files.length) pendingLaunch = launch;
    createWindow();
    updater.scheduleAutoCheck();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

app.on("before-quit", () => {
  updater.dispose();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

module.exports = {
  APP_ID,
  IMAGE_EXTENSIONS,
  MAX_EXPORT_PAGES,
  MAX_IMAGE_BYTES,
  MAX_PDF_BYTES,
  createWindow,
  getIconPath,
  getPdfFromArgs,
  getSamplePdfPath,
  initShellIntegration,
  isImagePath,
  isPdfPath,
  isValidImageBytes,
  isValidPdfBytes,
  normalizePngName,
  parseLaunchArgs,
  readImageFile,
  readPdfFile,
  resolveImagePath,
  resolvePdfPath,
  sanitizeDialogOptions,
  setShellIntegration,
  shellStatus,
  SHELL_VERBS,
};
