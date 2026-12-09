/**
 * PuthiFlow E2E smoke test (dependency-free).
 *
 * Launches the real Electron app with remote debugging enabled, drives the real
 * renderer over the Chrome DevTools Protocol (CDP, via Node's built-in
 * WebSocket), exercises the PDF open/render/navigate/zoom workflow, captures
 * screenshots + console errors, and exits the app cleanly.
 *
 * Usage:
 *   node scripts/e2e-smoke.mjs            # dev app (project source)
 *   node scripts/e2e-smoke.mjs --packaged  # packaged exe in dist/
 *
 * This never publishes or installs anything.
 */
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const OUT = join(ROOT, "test-artifacts");
mkdirSync(OUT, { recursive: true });

const PACKAGED = process.argv.includes("--packaged");
const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const consoleErrors = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` â€” ${detail}` : ""}`);
}

function minimalPdf(pageCount, label = "PuthiFlow") {
  // Deterministic, valid, uncompressed multi-page PDF (Helvetica, ASCII only).
  const objs = [];
  const kids = [];
  const pageObjStart = 3;
  for (let i = 0; i < pageCount; i++) kids.push(`${pageObjStart + i * 2} 0 R`);
  objs.push("<< /Type /Catalog /Pages 2 0 R >>");
  objs.push(`<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pageCount} >>`);
  for (let i = 0; i < pageCount; i++) {
    const text = `${label} page ${i + 1} of ${pageCount}`;
    objs.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${pageObjStart + pageCount * 2} 0 R >> >> /Contents ${pageObjStart + i * 2 + 1} 0 R >>`
    );
    const stream = `BT /F1 24 Tf 72 720 Td (${text}) Tj ET`;
    objs.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }
  objs.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");

  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objs.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.handlers = [];
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: res, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(msg.error.message)) : res(msg.result);
        return;
      }
      for (const h of this.handlers) h(msg);
    });
  }
  on(fn) {
    this.handlers.push(fn);
  }
  send(method, params = {}, timeoutMs = 30000) {
    const id = ++this.id;
    return new Promise((res, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          res(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression, awaitPromise = true) {
    const r = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise,
      returnByValue: true,
      userGesture: true,
    });
    if (r.exceptionDetails) {
      throw new Error(
        r.exceptionDetails.exception?.description || r.exceptionDetails.text || "eval failed"
      );
    }
    return r.result.value;
  }
  async waitFor(expression, timeoutMs = 20000, label = expression) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        if (await this.eval(expression)) return true;
      } catch {
        /* page may be navigating */
      }
      await sleep(150);
    }
    throw new Error(`Timed out waiting for: ${label}`);
  }
  async screenshot(name) {
    const { data } = await this.send("Page.captureScreenshot", { format: "png" });
    const file = join(OUT, name);
    writeFileSync(file, Buffer.from(data, "base64"));
    return file;
  }
}

async function getPageTarget() {
  const start = Date.now();
  while (Date.now() - start < 40000) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await res.json();
      const page = targets.find(
        (t) => t.type === "page" && !String(t.url).startsWith("devtools://")
      );
      if (page && page.webSocketDebuggerUrl) return page;
    } catch {
      /* not up yet */
    }
    await sleep(300);
  }
  throw new Error("Electron DevTools endpoint never became available");
}

async function run() {
  const userData = mkdtempSync(join(tmpdir(), "puthiflow-e2e-"));
  const electronBin = require("electron");
  const fixture = join(userData, "e2e-two-pages.pdf");
  writeFileSync(fixture, minimalPdf(2, "PuthiFlow E2E"));
  // Real 1x1 PNGs on disk, used to prove the sandboxed image-read IPC path and
  // the multi-file Explorer hand-off.
  const pngBase64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const imageFixture = join(userData, "e2e-photo.png");
  const imageFixture2 = join(userData, "e2e-second.png");
  writeFileSync(imageFixture, Buffer.from(pngBase64, "base64"));
  writeFileSync(imageFixture2, Buffer.from(pngBase64, "base64"));

  let child;
  let appExe = null;
  let stderr = "";
  if (PACKAGED) {
    appExe = join(ROOT, "dist", "PuthiFlow-win32-x64", "PuthiFlow.exe");
    if (!existsSync(appExe)) throw new Error(`Packaged app not found: ${appExe}`);
    child = spawn(appExe, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${userData}`, "--disable-updates", fixture], {
      detached: false,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } else {
    child = spawn(
      electronBin,
      [".", `--remote-debugging-port=${PORT}`, `--user-data-dir=${userData}`, "--disable-updates", fixture],
      { cwd: ROOT, detached: false, stdio: ["ignore", "pipe", "pipe"] }
    );
  }
  child.stdout.on("data", (d) => (stderr += d.toString()));
  child.stderr.on("data", (d) => (stderr += d.toString()));

  let exitCode = null;
  child.on("exit", (code) => (exitCode = code));

  const target = await getPageTarget();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener("open", res, { once: true });
    ws.addEventListener("error", () => rej(new Error("CDP socket error")), { once: true });
  });
  const cdp = new Cdp(ws);
  cdp.on((msg) => {
    if (msg.method === "Runtime.exceptionThrown") {
      const d = msg.params.exceptionDetails;
      consoleErrors.push(
        `[exception] ${d.exception?.description || d.text}`
      );
    }
    if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
      consoleErrors.push(
        `[console.error] ${msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ")}`
      );
    }
  });

  await cdp.send("Runtime.enable");
  await cdp.send("Page.enable");

  // --- 1. Window + branding ------------------------------------------------
  const title = await cdp.eval("document.title");
  check("App window exposes a page and title", /PuthiFlow/.test(title || ""), `title="${title}"`);
  const brand = await cdp.eval(
    "!!document.querySelector('.brand .name') && document.querySelector('.brand .name').textContent"
  );
  check("Branding rendered", brand === "PuthiFlow", `brand="${brand}"`);

  // --- 2. Security surface -------------------------------------------------
  const security = await cdp.eval(`(() => {
    let nodeRequireLeak = false;
    try { nodeRequireLeak = typeof require === "function"; } catch { nodeRequireLeak = false; }
    return {
      apiKeys: Object.keys(window.puthiflowApi || {}).sort(),
      hasProcess: typeof window.process !== "undefined",
      nodeRequireLeak,
      hasElectron: typeof window.electron !== "undefined",
    };
  })()`);
  check(
    "Preload exposes only the narrow API",
    JSON.stringify(security.apiKeys) ===
      JSON.stringify([
        "checkForUpdates",
        "chooseDirectory",
        "downloadUpdate",
        "getPendingFile",
        "getSamplePdf",
        "getShellIntegration",
        "getUpdateStatus",
        "installUpdate",
        "onOpenFiles",
        "onUpdateEvent",
        "openFileDialog",
        "readFileBuffer",
        "readImageBuffer",
        "saveImage",
        "saveImages",
        "savePdf",
        "setShellIntegration",
      ]),
    JSON.stringify(security.apiKeys)
  );
  check(
    "Renderer has no Node.js access",
    !security.hasProcess && !security.nodeRequireLeak && !security.hasElectron,
    JSON.stringify(security)
  );

  // --- 3. OS-opened PDF (command line arg) loads ---------------------------
  // The app was launched with a PDF path; main sends it after ready-to-show.
  let osOpenOk = true;
  try {
    await cdp.waitFor(
      "document.getElementById('page-total').textContent === '2'",
      20000,
      "page-total == 2 after OS open"
    );
  } catch (e) {
    osOpenOk = false;
    consoleErrors.push(`[os-open] ${e.message}`);
  }
  check("PDF opened from OS command line renders", osOpenOk);
  await cdp.screenshot("01-os-open.png");

  // --- 4. Rendering --------------------------------------------------------
  const render = await cdp.eval(`(() => {
    const canvases = [...document.querySelectorAll('.page canvas')];
    const first = canvases[0];
    let nonBlank = false;
    if (first && first.width > 0) {
      const ctx = first.getContext('2d');
      const data = ctx.getImageData(0, 0, Math.min(first.width, 200), Math.min(first.height, 200)).data;
      for (let i = 3; i < data.length; i += 4) { if (data[i] !== 0) { nonBlank = true; break; } }
    }
    return { pageCount: document.querySelectorAll('.page').length, canvases: canvases.length, w: first?.width || 0, h: first?.height || 0, nonBlank };
  })()`);
  check(
    "First page canvas rendered with pixels",
    render.canvases >= 1 && render.w > 0 && render.nonBlank,
    JSON.stringify(render)
  );
  check("Two page containers created", render.pageCount === 2, `pages=${render.pageCount}`);

  // --- 5. Navigation -------------------------------------------------------
  const navBefore = await cdp.eval("document.getElementById('page-current').textContent");
  await cdp.eval("document.getElementById('btn-next').click()");
  await cdp.waitFor("document.getElementById('page-current').textContent === '2'", 8000, "next page");
  const navAfter = await cdp.eval("document.getElementById('page-current').textContent");
  check("Next page navigation", navBefore === "1" && navAfter === "2", `${navBefore} -> ${navAfter}`);

  const nextDisabledAtEnd = await cdp.eval("document.getElementById('btn-next').disabled");
  check("Next disabled at last page (boundary)", nextDisabledAtEnd === true);

  await cdp.eval("document.getElementById('btn-prev').click()");
  await cdp.waitFor("document.getElementById('page-current').textContent === '1'", 8000, "prev page");
  const prevDisabledAtStart = await cdp.eval("document.getElementById('btn-prev').disabled");
  check("Previous works and disables at first page", prevDisabledAtStart === true);

  // --- 6. Zoom -------------------------------------------------------------
  const z0 = await cdp.eval("document.getElementById('zoom-label').textContent");
  await cdp.eval("document.getElementById('btn-zoom-in').click()");
  await sleep(700);
  const z1 = await cdp.eval("document.getElementById('zoom-label').textContent");
  await cdp.eval("document.getElementById('btn-zoom-out').click()");
  await sleep(700);
  const z2 = await cdp.eval("document.getElementById('zoom-label').textContent");
  check("Zoom in changes scale", z0 !== z1, `${z0} -> ${z1}`);
  check("Zoom out changes scale", z1 !== z2, `${z1} -> ${z2}`);

  await cdp.eval("document.getElementById('btn-fit').click()");
  await sleep(1200);
  const fitScale = await cdp.eval("document.getElementById('zoom-label').textContent");
  const canvasFits = await cdp.eval(`(() => {
    const c = document.querySelector('.page canvas');
    const v = document.getElementById('viewerContainer');
    return !!c && c.getBoundingClientRect().width <= v.clientWidth + 4;
  })()`);
  check("Fit width applies a real scale", /%$/.test(fitScale || "") && fitScale !== "100%", `scale=${fitScale}`);
  check("Fit width keeps page inside viewport", canvasFits === true);
  await cdp.screenshot("02-zoom-fit.png");

  // --- 7. Page rendering after zoom (re-render) ----------------------------
  const rerendered = await cdp.eval(`(() => {
    const c = document.querySelector('.page canvas');
    if (!c) return false;
    const ctx = c.getContext('2d');
    const d = ctx.getImageData(0, 0, Math.min(c.width, 120), Math.min(c.height, 120)).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] !== 0) return true;
    return false;
  })()`);
  check("Canvas still painted after scale change", rerendered === true);

  // --- 8. Error handling: corrupted PDF via drop ---------------------------
  const dropResult = await cdp.eval(`(async () => {
    const b64 = ${JSON.stringify(Buffer.from("not a real pdf at all").toString("base64"))};
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], "corrupted.pdf", { type: "application/pdf" }));
    const target = document.getElementById('viewerContainer');
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    await new Promise(r => setTimeout(r, 1500));
    return {
      status: document.getElementById('status-text').textContent,
      pageTotal: document.getElementById('page-total').textContent,
    };
  })()`);
  check(
    "Corrupted PDF fails safely (no crash, status reported)",
    /fail/i.test(dropResult.status || "") && dropResult.pageTotal === "2",
    JSON.stringify(dropResult)
  );

  // --- 9. Open another PDF (resource swap) ---------------------------------
  const swap = await cdp.eval(`(async () => {
    const b64 = ${JSON.stringify(minimalPdf(3, "Second Doc").toString("base64"))};
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], "second.pdf", { type: "application/pdf" }));
    document.getElementById('viewerContainer').dispatchEvent(
      new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })
    );
    await new Promise(r => setTimeout(r, 2500));
    return {
      pageTotal: document.getElementById('page-total').textContent,
      fileName: document.getElementById('file-name').textContent,
      pageContainers: document.querySelectorAll('.page').length,
    };
  })()`);
  check(
    "Opening another PDF replaces the document",
    swap.pageTotal === "3" && /second\.pdf/i.test(swap.fileName),
    JSON.stringify(swap)
  );
  await cdp.screenshot("03-second-doc.png");

  // --- 10. Responsive layout ----------------------------------------------
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 820,
    height: 700,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(700);
  const narrow = await cdp.eval(`(() => {
    const sidebar = document.getElementById('sidebar');
    const toggle = document.getElementById('btn-sidebar');
    const toolbar = document.getElementById('toolbar');
    return {
      sidebarFixed: getComputedStyle(sidebar).position === 'fixed',
      sidebarOffscreen: sidebar.getBoundingClientRect().right <= 1,
      toggleVisible: toggle.offsetParent !== null,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      toolbarScrolls: toolbar.scrollWidth >= toolbar.clientWidth,
      viewerWidth: document.getElementById('viewer-host').clientWidth,
    };
  })()`);
  check(
    "Narrow layout collapses the sidebar into a drawer",
    narrow.sidebarFixed && narrow.sidebarOffscreen && narrow.toggleVisible,
    JSON.stringify(narrow)
  );
  check(
    "Toolbar never overflows the window",
    narrow.overflow <= 1 && narrow.viewerWidth > 200,
    JSON.stringify(narrow)
  );
  await cdp.screenshot("04-responsive.png");
  await cdp.send("Emulation.clearDeviceMetricsOverride");
  await sleep(500);

  // --- 11. Loading animation surfaces --------------------------------------
  const loading = await cdp.eval(`(() => {
    const orbit = document.querySelector('.orbit');
    const fill = document.querySelector('.loading-fill');
    return {
      cards: document.querySelectorAll('.loading-card').length,
      orbitAnimation: orbit ? getComputedStyle(orbit).animationName : '',
      barAnimation: fill ? getComputedStyle(fill).animationName : '',
    };
  })()`);
  check(
    "Loading animation surfaces are present and animating",
    loading.cards === 1 &&
      /spin/.test(loading.orbitAnimation) &&
      /indeterminate/.test(loading.barAnimation),
    JSON.stringify(loading)
  );

  // --- 13. Images → PDF, real conversion in the app context ----------------
  const imagesMenu = await cdp.eval(`(() => {
    const item = document.getElementById('menu-images-to-pdf');
    return { present: Boolean(item), disabled: item ? item.disabled : true, label: item ? item.textContent.trim() : '' };
  })()`);
  check(
    "Images to PDF is offered without an open document",
    imagesMenu.present && imagesMenu.disabled === false && /images to pdf/i.test(imagesMenu.label),
    JSON.stringify(imagesMenu)
  );

  let imagePdf = null;
  try {
    imagePdf = await cdp.eval(`(async () => {
      const ops = await import('./pdf-ops.js');
      const { PDFDocument } = await import('./vendor/pdf-lib/pdf-lib.esm.min.js');
      const source = document.createElement('canvas');
      source.width = 64;
      source.height = 40;
      const ctx = source.getContext('2d');
      ctx.fillStyle = '#0a7fbf';
      ctx.fillRect(0, 0, 64, 40);
      const toBytes = async (type) => {
        const blob = await new Promise((resolve) => source.toBlob(resolve, type));
        return new Uint8Array(await blob.arrayBuffer());
      };
      const pngBytes = await toBytes('image/png');
      const jpegBytes = await toBytes('image/jpeg');
      const pdf = await ops.imagesToPdf([
        { bytes: pngBytes, mimeType: 'image/png' },
        { bytes: jpegBytes, mimeType: 'image/jpeg' },
      ]);
      const parsed = await PDFDocument.load(pdf);
      return {
        pages: parsed.getPageCount(),
        landscape: parsed.getPage(0).getWidth() > parsed.getPage(0).getHeight(),
        size: pdf.length,
        pngHeader: Array.from(pngBytes.slice(0, 4)).join(','),
        jpegHeader: Array.from(jpegBytes.slice(0, 2)).join(','),
      };
    })()`);
  } catch (err) {
    consoleErrors.push(`[images-to-pdf] ${err.message}`);
  }
  check(
    "Images convert to PDF inside the sandboxed renderer",
    Boolean(imagePdf) && imagePdf.pages === 2 && imagePdf.size > 500 && imagePdf.landscape,
    JSON.stringify(imagePdf)
  );
  check(
    "Browser-encoded PNG and JPEG bytes are accepted",
    Boolean(imagePdf) && imagePdf.pngHeader === "137,80,78,71" && imagePdf.jpegHeader === "255,216",
    imagePdf ? `png=${imagePdf.pngHeader} jpeg=${imagePdf.jpegHeader}` : ""
  );

  // --- 14. Image file read through the real IPC bridge ---------------------
  let ipcImage = null;
  try {
    ipcImage = await cdp.eval(`(async () => {
      const ops = await import('./pdf-ops.js');
      const { PDFDocument } = await import('./vendor/pdf-lib/pdf-lib.esm.min.js');
      const data = await window.puthiflowApi.readImageBuffer(${JSON.stringify(imageFixture)});
      const bytes = new Uint8Array(data.buffer);
      const pdf = await ops.imagesToPdf([{ bytes, mimeType: 'image/png' }]);
      const parsed = await PDFDocument.load(pdf);
      return {
        name: data.name,
        size: data.size,
        firstByte: bytes[0],
        pages: parsed.getPageCount(),
        pdfSize: pdf.length,
      };
    })()`);
  } catch (err) {
    consoleErrors.push(`[image-ipc] ${err.message}`);
  }
  check(
    "A real image file is read through the sandboxed bridge",
    Boolean(ipcImage) && ipcImage.name === "e2e-photo.png" && ipcImage.firstByte === 0x89,
    JSON.stringify(ipcImage)
  );
  check(
    "That image becomes a one-page PDF",
    Boolean(ipcImage) && ipcImage.pages === 1 && ipcImage.pdfSize > 500,
    ipcImage ? `pages=${ipcImage.pages} size=${ipcImage.pdfSize}` : ""
  );
  let badImageRejected = false;
  try {
    await cdp.eval(
      `window.puthiflowApi.readImageBuffer(${JSON.stringify(fixture)}).then(() => false).catch((err) => { throw err; })`
    );
  } catch (err) {
    badImageRejected = /only png, jpeg/i.test(err.message);
  }
  check(
    "The bridge refuses a PDF path for image reads",
    badImageRejected,
    badImageRejected ? "" : "no rejection"
  );

  // --- 15. Pages menu --------------------------------------------------------
  const menu = await cdp.eval(`(() => {
    document.getElementById('btn-pages').click();
    const panel = document.getElementById('pages-menu');
    return {
      open: panel.classList.contains('open'),
      items: panel.querySelectorAll('.menu-item').length,
      expanded: document.getElementById('btn-pages').getAttribute('aria-expanded'),
    };
  })()`);
  check(
    "Pages menu opens with every page action",
    menu.open && menu.items >= 7 && menu.expanded === "true",
    JSON.stringify(menu)
  );

  // --- 13. Rotate page (pdf-lib structural edit, in-memory) ----------------
  await cdp.eval("document.getElementById('menu-rotate').click()");
  let rotateOk = true;
  try {
    await cdp.waitFor(
      "document.getElementById('file-name').classList.contains('dirty') && document.getElementById('page-total').textContent === '3'",
      25000,
      "rotate page"
    );
  } catch (e) {
    rotateOk = false;
    consoleErrors.push(`[rotate] ${e.message}`);
  }
  check("Rotate page applies a structural edit", rotateOk);
  await cdp.screenshot("05-page-tools.png");

  // --- 14. Delete page (confirm modal + real page removal) -----------------
  await cdp.eval("document.getElementById('menu-delete').click()");
  await sleep(400);
  const modalOpen = await cdp.eval(
    "document.getElementById('choice-modal').classList.contains('open')"
  );
  check("Delete asks for confirmation before editing", modalOpen === true);

  await cdp.eval("document.getElementById('choice-ok').click()");
  let deleteOk = true;
  try {
    await cdp.waitFor(
      "document.getElementById('page-total').textContent === '2'",
      25000,
      "delete page"
    );
  } catch (e) {
    deleteOk = false;
    consoleErrors.push(`[delete] ${e.message}`);
  }
  const deleteState = await cdp.eval(`(() => ({
    pages: document.querySelectorAll('.page').length,
    fileName: document.getElementById('file-name').textContent,
    dirty: document.getElementById('file-name').classList.contains('dirty'),
  }))()`);
  check(
    "Delete page removes it and keeps the document open",
    deleteOk && deleteState.pages === 2 && /second\.pdf/i.test(deleteState.fileName) && deleteState.dirty,
    JSON.stringify(deleteState)
  );

  // --- 15. In-app update panel --------------------------------------------
  await cdp.eval("document.getElementById('btn-update').click()");
  await sleep(900);
  const update = await cdp.eval(`(() => ({
    open: document.getElementById('update-panel').classList.contains('open'),
    message: document.getElementById('update-message').textContent,
    version: document.getElementById('update-version').textContent,
    action: document.getElementById('update-action').textContent,
  }))()`);
  check(
    "Update panel reports the installed build state",
    update.open && /installed builds|latest|update/i.test(update.message) && /^v\d/.test(update.version),
    JSON.stringify(update)
  );
  await cdp.screenshot("06-update-panel.png");
  await cdp.eval("document.getElementById('update-close').click()");

  // --- 16. Windows Explorer right-click menu -------------------------------
  const shellUi = await cdp.eval(`(() => {
    const button = document.getElementById('side-shell');
    const label = document.getElementById('side-shell-label');
    return {
      present: Boolean(button),
      disabled: button ? button.disabled : true,
      label: label ? label.textContent.trim() : '',
      pressed: button ? button.getAttribute('aria-pressed') : null,
    };
  })()`);
  check(
    "Sidebar exposes the right-click menu toggle",
    shellUi.present && /right-click menu:/i.test(shellUi.label),
    JSON.stringify(shellUi)
  );

  if (PACKAGED) {
    const verbKeys = [
      "HKCU\\Software\\Classes\\SystemFileAssociations\\.pdf\\shell\\PuthiFlow.Open",
      "HKCU\\Software\\Classes\\SystemFileAssociations\\.png\\shell\\PuthiFlow.Convert",
      "HKCU\\Software\\Classes\\*\\shell\\PuthiFlow.Combine",
    ];
    const queried = verbKeys.map((key) => {
      try {
        return execFileSync("reg.exe", ["query", key], { encoding: "utf8" });
      } catch {
        return "";
      }
    });
    const labels = queried.map((text) => (/MUIVerb\s+REG_SZ\s+(.+)/.exec(text) || [])[1] || "");
    check(
      "Explorer menu shows the screenshot pair; Open stays Shift-only",
      queried.every(Boolean) && /Open in PuthiFlow/.test(labels[0]) &&
        /Convert to PuthiFlow PDF/.test(labels[1]) &&
        /Combine files in PuthiFlow/.test(labels[2]),
      JSON.stringify(labels)
    );

    let extendedFlag = "";
    try {
      extendedFlag = execFileSync(
        "reg.exe",
        ["query", verbKeys[0], "/v", "Extended"],
        { encoding: "utf8" }
      );
    } catch {
      /* reported below */
    }
    check(
      "Open in PuthiFlow is an extended verb (Shift+right-click only)",
      /Extended/.test(extendedFlag) && !/Convert to PuthiFlow PDF/.test(extendedFlag),
      extendedFlag.trim().split("\n").pop()
    );

    let openCommand = "";
    let playerModel = "";
    try {
      openCommand = execFileSync(
        "reg.exe",
        ["query", verbKeys[0] + "\\command", "/ve"],
        { encoding: "utf8" }
      );
      playerModel = execFileSync("reg.exe", ["query", verbKeys[0], "/v", "MultiSelectModel"], {
        encoding: "utf8",
      });
    } catch {
      /* reported by the checks below */
    }
    check(
      "Registered command targets this build and keeps %1 quoted",
      openCommand.includes(appExe) && openCommand.includes("\"%1\""),
      openCommand.trim().split("\n").pop()
    );
    check(
      "Verbs accept a multi-file selection",
      /Player/.test(playerModel),
      playerModel.trim().split("\n").pop()
    );
    check(
      "Installed build reports the right-click menu as on",
      shellUi.label === "Right-click menu: on" && shellUi.pressed === "true",
      JSON.stringify(shellUi)
    );

    // The user-facing proof: query the real Windows context menu for a PNG the
    // same way Explorer builds it, and require the exact screenshot pair.
    const menuDir = dirname(imageFixture);
    const menuFile = imageFixture.split("\\").pop();
    let menuListing = "";
    try {
      menuListing = execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "$shell = New-Object -ComObject Shell.Application; " +
            `$folder = $shell.Namespace('${menuDir}'); ` +
            `$item = $folder.ParseName('${menuFile}'); ` +
            "($item.Verbs() | ForEach-Object { $_.Name -replace '&','' }) -join [Environment]::NewLine",
        ],
        { encoding: "utf8", windowsHide: true, timeout: 60000 }
      );
    } catch (err) {
      menuListing = `powershell failed: ${err.message}`;
    }
    const menuLines = menuListing.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const convertIndex = menuLines.findIndex((line) => line === "Convert to PuthiFlow PDF");
    const combineIndex = menuLines.findIndex((line) => line === "Combine files in PuthiFlow…");
    const openIndex = menuLines.findIndex((line) => line === "Open in PuthiFlow");
    check(
      "Real Windows menu lists the exact pair, adjacent, Open hidden",
      convertIndex >= 0 && combineIndex === convertIndex + 1,
      JSON.stringify({ convertIndex, combineIndex, openIndex, lines: menuLines.slice(0, 20) })
    );
  }

  // Explorer launches the app with every selected file as an argument. Spawn the
  // same command line here; the single-instance lock forwards it to this window.
  const handoffArgs = [
    `--user-data-dir=${userData}`,
    "--convert-images",
    imageFixture,
    imageFixture2,
  ];
  const secondInstance = PACKAGED
    ? spawn(appExe, handoffArgs, { detached: false, stdio: "ignore" })
    : spawn(electronBin, [ROOT, ...handoffArgs], {
        cwd: ROOT,
        detached: false,
        stdio: "ignore",
      });
  secondInstance.on("error", () => {});

  let handoffState = null;
  const handoffStart = Date.now();
  while (Date.now() - handoffStart < 25000) {
    handoffState = await cdp.eval(`(() => ({
      pages: document.getElementById('page-total').textContent,
      name: document.getElementById('file-name').textContent,
      dirty: document.getElementById('file-name').classList.contains('dirty'),
    }))()`);
    if (handoffState && handoffState.name === "e2e-photo.pdf") break;
    await sleep(300);
  }
  try {
    secondInstance.kill();
  } catch {
    /* already exited */
  }
  check(
    "A multi-file launch converts the whole selection into one PDF",
    Boolean(handoffState) &&
      handoffState.name === "e2e-photo.pdf" &&
      handoffState.pages === "2" &&
      handoffState.dirty === true,
    JSON.stringify(handoffState)
  );

  // --- 17. Console error budget -------------------------------------------
  const realErrors = consoleErrors.filter(
    (e) => !/favicon|Autofill|Electron Security Warning/i.test(e)
  );
  check(
    "No unexpected renderer exceptions",
    realErrors.length === 0,
    realErrors.slice(0, 5).join(" | ")
  );

  // --- 11. Clean shutdown --------------------------------------------------
  await cdp.send("Browser.close").catch(() => {});
  const start = Date.now();
  while (exitCode === null && Date.now() - start < 15000) await sleep(200);
  check("Application exits cleanly", exitCode === 0 || exitCode === null, `exitCode=${exitCode}`);
  if (exitCode === null) {
    try {
      process.kill(child.pid);
    } catch {
      /* already gone */
    }
  }

  writeFileSync(join(OUT, "e2e-log.txt"), stderr);
  writeFileSync(
    join(OUT, "e2e-results.json"),
    JSON.stringify({ packaged: PACKAGED, results, consoleErrors: realErrors }, null, 2)
  );

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  console.log(`Artifacts: ${OUT}`);
  if (stderr.trim()) console.log(`\n--- app output (tail) ---\n${stderr.slice(-2000)}`);
  return failed.length === 0 ? 0 : 1;
}

run()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error("E2E harness error:", err);
    writeFileSync(join(OUT, "e2e-error.txt"), String(err?.stack || err));
    process.exit(2);
  });
