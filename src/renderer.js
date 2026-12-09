// PuthiFlow Renderer - PDF viewer + editor (forms, text, draw, highlight, signature, search)
import * as pdfjsLib from "./vendor/pdfjs/build/pdf.mjs";
import { EventBus, PDFViewer, PDFFindController } from "./vendor/pdfjs/web/pdf_viewer.mjs";

const AnnotationEditorType = pdfjsLib.AnnotationEditorType;

pdfjsLib.GlobalWorkerOptions.workerSrc = "./vendor/pdfjs/build/pdf.worker.mjs";

const state = {
  pdfDoc: null,
  fileName: "",
  filePath: null,
  scale: 1.0,
  pendingSignatureDataUrl: null,
  editorMode: "select", // select|text|draw|highlight|signature
};

const el = {};
const $ = (id) => document.getElementById(id);

let eventBus;
let pdfViewer;
let findController;

function setStatus(text) { if (el.statusText) el.statusText.textContent = text; }

function updateUi() {
  const hasDoc = !!state.pdfDoc;
  const pageNum = pdfViewer ? pdfViewer.currentPageNumber : 0;
  const pageCount = pdfViewer ? pdfViewer.pagesCount : 0;
  el.pageCurrent.textContent = String(pageCount ? pageNum : 0);
  el.pageTotal.textContent = String(pageCount || 0);
  el.pageIndicator.textContent = `${pageCount ? pageNum : 0} / ${pageCount || 0}`;
  el.zoomLabel.textContent = Math.round((pdfViewer?.currentScale || state.scale || 1) * 100) + "%";
  el.fileName.textContent = state.fileName || "No document open";

  el.btnPrev.disabled = !hasDoc || pageNum <= 1;
  el.btnNext.disabled = !hasDoc || pageNum >= pageCount;
  el.btnZoomIn.disabled = !hasDoc;
  el.btnZoomOut.disabled = !hasDoc;
  el.btnFit.disabled = !hasDoc;
  el.btnPrint.disabled = !hasDoc;
  el.btnSave.disabled = !hasDoc;
  el.toolSelect.disabled = !hasDoc;
  el.toolText.disabled = !hasDoc;
  el.toolDraw.disabled = !hasDoc;
  el.toolHighlight.disabled = !hasDoc;
  el.toolSign.disabled = !hasDoc;
  el.fontSelect.disabled = !hasDoc;
  el.btnSearchPrev.disabled = !hasDoc;
  el.btnSearchNext.disabled = !hasDoc;
  el.searchInput.disabled = !hasDoc;
}

function showViewer() { el.emptyState.style.display = "none"; }
function showEmpty() { el.emptyState.style.display = "flex"; }

function setActiveTool(tool) {
  state.editorMode = tool;
  for (const [name, node] of [["select", el.toolSelect], ["text", el.toolText], ["draw", el.toolDraw], ["highlight", el.toolHighlight], ["signature", el.toolSign]]) {
    node.classList.toggle("active", name === tool);
  }
}

function applyEditorMode(tool) {
  if (!pdfViewer) return;
  setActiveTool(tool);
  const T = AnnotationEditorType;
  switch (tool) {
    case "text":
      pdfViewer.annotationEditorMode = { mode: T.FREETEXT };
      setStatus("Text mode: click on page to add text (Unicode/Bangla supported)");
      break;
    case "draw":
      pdfViewer.annotationEditorMode = { mode: T.INK };
      setStatus("Draw mode: draw on the page");
      break;
    case "highlight":
      pdfViewer.annotationEditorMode = { mode: T.HIGHLIGHT };
      setStatus("Highlight mode: select text to highlight");
      break;
    case "signature":
      // keep select mode; signature is inserted as stamp image after drawing
      pdfViewer.annotationEditorMode = { mode: T.STAMP };
      openSignatureModal();
      setStatus("Signature mode: draw signature, then click page to place");
      break;
    case "select":
    default:
      pdfViewer.annotationEditorMode = { mode: T.NONE };
      setStatus("Select mode");
      break;
  }
}

async function loadPdfFromArrayBuffer(arrayBuffer, name, filePath = null) {
  try {
    setStatus("Loading PDF...");
    const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
    const loadingTask = pdfjsLib.getDocument({ data: bytes });
    const pdfDoc = await loadingTask.promise;
    state.pdfDoc = pdfDoc;
    state.fileName = name || "Document.pdf";
    state.filePath = filePath || null;
    pdfViewer.setDocument(pdfDoc);
    findController.setDocument(pdfDoc);
    showViewer();
    updateUi();
    setStatus("Opened: " + state.fileName);
  } catch (err) {
    console.error("PDF load failed:", err);
    setStatus("Failed to open PDF");
    alert("Could not open this PDF file.\n\n" + (err && err.message ? err.message : String(err)));
  }
}

async function openFromFilePicker() {
  if (window.puthiflowApi && window.puthiflowApi.openFileDialog && window.puthiflowApi.readFileBuffer) {
    try {
      const result = await window.puthiflowApi.openFileDialog({
        properties: ["openFile"],
        filters: [{ name: "PDF Files", extensions: ["pdf"] }]
      });
      if (!result || result.canceled || !result.filePaths || !result.filePaths[0]) return;
      const filePath = result.filePaths[0];
      const data = await window.puthiflowApi.readFileBuffer(filePath);
      const bytes = data && data.buffer ? new Uint8Array(data.buffer) : new Uint8Array(data);
      const name = (data && data.name) ? data.name : (filePath.split(/[\\/]/).pop() || "Document.pdf");
      await loadPdfFromArrayBuffer(bytes, name, filePath);
      return;
    } catch (err) {
      console.warn("Native open failed, fallback:", err);
    }
  }
  el.filePicker.value = "";
  el.filePicker.click();
}

async function handleFileInputChange(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  const buffer = await file.arrayBuffer();
  await loadPdfFromArrayBuffer(buffer, file.name, null);
}

async function openSample() {
  try {
    setStatus("Loading sample...");
    for (const url of ["../test.pdf", "./test.pdf", "test.pdf"]) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const buf = await res.arrayBuffer();
        await loadPdfFromArrayBuffer(buf, "test.pdf", null);
        return;
      } catch (_) { /* try next */ }
    }
    throw new Error("Sample PDF not found");
  } catch (err) {
    alert("Could not open sample PDF.\n\n" + (err && err.message ? err.message : err));
  }
}

function onPrev() { if (!pdfViewer || pdfViewer.currentPageNumber <= 1) return; pdfViewer.currentPageNumber -= 1; }
function onNext() { if (!pdfViewer || pdfViewer.currentPageNumber >= pdfViewer.pagesCount) return; pdfViewer.currentPageNumber += 1; }
function zoomIn() { if (!pdfViewer) return; pdfViewer.currentScale = Math.min((pdfViewer.currentScale || 1) + 0.1, 4); }
function zoomOut() { if (!pdfViewer) return; pdfViewer.currentScale = Math.max((pdfViewer.currentScale || 1) - 0.1, 0.3); }
function fitWidth() { if (!pdfViewer) return; pdfViewer.currentScaleValue = "page-width"; }

function doPrint() {
  // Browser/Electron print of current view; for full fidelity users can Save then print.
  window.print();
}

async function savePdf() {
  if (!state.pdfDoc) return;
  try {
    setStatus("Saving PDF...");
    const data = await state.pdfDoc.saveDocument();
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    const defaultPath = state.fileName ? state.fileName.replace(/\.pdf$/i, "") + "-edited.pdf" : "document-edited.pdf";
    if (window.puthiflowApi && window.puthiflowApi.savePdf) {
      const result = await window.puthiflowApi.savePdf(defaultPath, bytes);
      if (result && !result.canceled) {
        setStatus("Saved: " + (result.filePath || defaultPath));
      } else {
        setStatus("Save canceled");
      }
      return;
    }
    // Fallback download
    const blob = new Blob([bytes], { type: "application/pdf" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = defaultPath;
    a.click();
    URL.revokeObjectURL(a.href);
    setStatus("Saved: " + defaultPath);
  } catch (err) {
    console.error("Save failed:", err);
    setStatus("Save failed");
    alert("Could not save PDF.\n\n" + (err && err.message ? err.message : err));
  }
}

// -------- Search ----------
function runSearch(direction = "next") {
  if (!findController) return;
  const query = (el.searchInput.value || "").trim();
  if (!query) { el.searchCount.textContent = ""; return; }
  const cmd = direction === "prev" ? "findprevious" : "find";
  eventBus.dispatch("find", { type: "", query, phraseSearch: true, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: direction === "prev" });
  // Also trigger again with proper command for older viewers
  eventBus.dispatch("find", { type: cmd, query, phraseSearch: true, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: direction === "prev" });
}

// -------- Signature ----------
function openSignatureModal() { el.sigModal.style.display = "flex"; }
function closeSignatureModal() { el.sigModal.style.display = "none"; }
function clearSignature() {
  const c = el.sigCanvas; const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0,0,c.width,c.height);
}
function initSignaturePad() {
  const canvas = el.sigCanvas;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.strokeStyle = "#111827"; ctx.lineWidth = 3; ctx.lineCap = "round"; ctx.lineJoin = "round";
  let drawing = false;
  const pos = (e) => {
    const r = canvas.getBoundingClientRect();
    const p = e.touches ? e.touches[0] : e;
    return { x: (p.clientX - r.left) * (canvas.width / r.width), y: (p.clientY - r.top) * (canvas.height / r.height) };
  };
  const start = (e) => { drawing = true; const p = pos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); e.preventDefault(); };
  const move = (e) => { if (!drawing) return; const p = pos(e); ctx.lineTo(p.x, p.y); ctx.stroke(); e.preventDefault(); };
  const end = () => { drawing = false; };
  canvas.addEventListener("mousedown", start); canvas.addEventListener("mousemove", move); window.addEventListener("mouseup", end);
  canvas.addEventListener("touchstart", start, {passive:false}); canvas.addEventListener("touchmove", move, {passive:false}); window.addEventListener("touchend", end);
}

async function insertSignature() {
  try {
    const dataUrl = el.sigCanvas.toDataURL("image/png");
    state.pendingSignatureDataUrl = dataUrl;
    // Switch to stamp editor and load image
    pdfViewer.annotationEditorMode = { mode: AnnotationEditorType.STAMP };
    // Try to set image for stamp editor (pdf.js supports this in modern builds)
    const ui = pdfViewer.annotationEditorUIManager;
    if (ui && typeof ui.addEditor === "function") {
      // fallback: user clicks to place; we also try programmatic
    }
    // Best-effort: dispatch paste-like image by using clipboard API not available; 
    // so we use the editor's image adding path if present
    if (ui && typeof ui.setSelected === "function" && ui._stampImageFile) {
      // ignore
    }
    // Use built-in stamp "add or get from clipboard" is not accessible; 
    // So place by creating an ImageBitmap and using annotation storage API is complex.
    // Practical approach: copy dataURL to clipboard as image and instruct user to paste/click.
    // Instead we implement a simple overlay placement:
    await placeSignatureOnCurrentPage(dataUrl);
    closeSignatureModal();
    setStatus("Signature inserted (drag/resize in editor if supported)");
    setActiveTool("select");
  } catch (err) {
    console.error(err);
    alert("Could not insert signature.\n\n" + (err && err.message ? err.message : err));
  }
}

async function placeSignatureOnCurrentPage(dataUrl) {
  // Convert to Image and draw onto a stamp annotation via editor layer by simulating paste
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const file = new File([blob], "signature.png", { type: "image/png" });

  const ui = pdfViewer.annotationEditorUIManager;
  // pdf.js v4 supports adding stamp editor via load image in some builds
  if (ui && ui._addEditorFromClipboard) {
    await ui._addEditorFromClipboard({ items: [{ type: "image/png", getAsFile: () => file }] });
    return;
  }
  // Fallback: trigger hidden file input for stamp (not available) -> draw on canvas overlay
  // As a reliable fallback, render signature onto current page canvas layer as an image annotation using stamp mode
  if (ui && typeof ui.addNewEditorOfType === "function") {
    // not public in this build
  }
  // Last fallback: open a temporary image in new tab? No. Instead place via annotation editor command
  // We'll use clipboard write if permitted
  try {
    const item = new ClipboardItem({ "image/png": blob });
    await navigator.clipboard.write([item]);
    alert("Signature copied. Click on the PDF page and press Ctrl+V to place it.");
  } catch (_) {
    // Final fallback: download signature and user can use stamp tool
    const a = document.createElement("a");
    a.href = dataUrl; a.download = "signature.png"; a.click();
    alert("Signature saved as image. Use a stamp/image workflow to place it. (Clipboard not available.)");
  }
}

// -------- Font / Unicode --------
function fontFamilyFor(font) {
  // Include both Unicode and Bijoy legacy fonts as fallbacks.
  const bijoy = "\"SutonnyMJ\",\"SutonnyOMJ\",\"SutonnySushreeMJ\",\"TonnyBanglaMJ\"";
  const unicode = "\"Nirmala UI\",\"Vrinda\",\"Noto Sans Bengali\",\"Kalpurush\",\"SolaimanLipi\",\"Siyam Rupali\"";
  return `"${font}",${unicode},${bijoy},"Segoe UI","Arial",sans-serif`;
}

function applySelectedFont() {
  const font = (el.fontSelect && el.fontSelect.value) || "Nirmala UI";
  document.documentElement.style.setProperty("--pf-editor-font", font);
  const family = fontFamilyFor(font);

  // Try to update pdf.js editor params (best-effort; depends on build support)
  try { eventBus?.dispatch("switchannotationeditorparams", { type: 1, value: font }); } catch (_) { /* best effort */ }
  try { eventBus?.dispatch("switchannotationeditorparams", { type: 1, value: family }); } catch (_) { /* best effort */ }

  // Apply to existing free text editors
  document.querySelectorAll(".freeTextEditor, .freeTextEditor .internal, .annotationEditorLayer .freeTextEditor").forEach(n => {
    n.style.fontFamily = family;
  });

  // For future editors, keep a style tag updated
  let style = document.getElementById("pf-font-style");
  if (!style) { style = document.createElement("style"); style.id = "pf-font-style"; document.head.appendChild(style); }
  style.textContent = `
    .annotationEditorLayer .freeTextEditor,
    .annotationEditorLayer .freeTextEditor .internal,
    .annotationEditorLayer .freeTextEditor .internal[contenteditable="true"] {
      font-family: ${family} !important;
    }
  `;

  setStatus("Font: " + font + " (Unicode + Bijoy supported)");
}

// -------- Bind UI --------
function bindUi() {
  el.viewerContainer = $("viewerContainer");
  el.emptyState = $("empty-state");
  el.filePicker = $("file-picker");
  el.fileName = $("file-name");
  el.pageCurrent = $("page-current");
  el.pageTotal = $("page-total");
  el.pageIndicator = $("page-indicator");
  el.zoomLabel = $("zoom-label");
  el.statusText = $("status-text");
  el.searchInput = $("search-input");
  el.searchCount = $("search-count");
  el.fontSelect = $("font-select");

  el.btnOpen = $("btn-open"); el.btnOpenEmpty = $("btn-open-empty"); el.navOpen = $("nav-open"); el.navSample = $("nav-sample");
  el.btnSave = $("btn-save"); el.btnPrint = $("btn-print");
  el.btnPrev = $("btn-prev"); el.btnNext = $("btn-next");
  el.btnZoomIn = $("btn-zoom-in"); el.btnZoomOut = $("btn-zoom-out"); el.btnFit = $("btn-fit");
  el.toolSelect = $("tool-select"); el.toolText = $("tool-text"); el.toolDraw = $("tool-draw"); el.toolHighlight = $("tool-highlight"); el.toolSign = $("tool-sign");
  el.btnSearchPrev = $("btn-search-prev"); el.btnSearchNext = $("btn-search-next");

  el.sigModal = $("sig-modal"); el.sigCanvas = $("sig-canvas"); el.sigClose = $("sig-close"); el.sigClear = $("sig-clear"); el.sigInsert = $("sig-insert");

  el.btnOpen.addEventListener("click", openFromFilePicker);
  el.btnOpenEmpty.addEventListener("click", openFromFilePicker);
  el.navOpen.addEventListener("click", openFromFilePicker);
  el.navSample.addEventListener("click", openSample);
  el.filePicker.addEventListener("change", handleFileInputChange);

  el.btnSave.addEventListener("click", savePdf);
  el.btnPrint.addEventListener("click", doPrint);
  el.btnPrev.addEventListener("click", onPrev);
  el.btnNext.addEventListener("click", onNext);
  el.btnZoomIn.addEventListener("click", zoomIn);
  el.btnZoomOut.addEventListener("click", zoomOut);
  el.btnFit.addEventListener("click", fitWidth);

  el.toolSelect.addEventListener("click", () => applyEditorMode("select"));
  el.toolText.addEventListener("click", () => applyEditorMode("text"));
  el.toolDraw.addEventListener("click", () => applyEditorMode("draw"));
  el.toolHighlight.addEventListener("click", () => applyEditorMode("highlight"));
  el.toolSign.addEventListener("click", () => applyEditorMode("signature"));

  el.fontSelect.addEventListener("change", applySelectedFont);

  el.searchInput.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); runSearch(e.shiftKey ? "prev" : "next"); } });
  el.btnSearchNext.addEventListener("click", () => runSearch("next"));
  el.btnSearchPrev.addEventListener("click", () => runSearch("prev"));

  el.sigClose.addEventListener("click", closeSignatureModal);
  el.sigClear.addEventListener("click", clearSignature);
  el.sigInsert.addEventListener("click", insertSignature);
  el.sigModal.addEventListener("click", (e) => { if (e.target === el.sigModal) closeSignatureModal(); });

  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey && (e.key === "o" || e.key === "O")) { e.preventDefault(); openFromFilePicker(); }
    if (e.ctrlKey && (e.key === "s" || e.key === "S")) { e.preventDefault(); savePdf(); }
    if (e.ctrlKey && (e.key === "f" || e.key === "F")) { e.preventDefault(); el.searchInput.focus(); el.searchInput.select(); }
  });
}

function initViewer() {
  eventBus = new EventBus();
  findController = new PDFFindController({ eventBus });
  pdfViewer = new PDFViewer({
    container: el.viewerContainer,
    eventBus,
    findController,
    annotationEditorMode: AnnotationEditorType.NONE,
    annotationMode: 2, // ENABLE_FORMS
    textLayerMode: 1,
    annotationEditorHighlightColors: "yellow=#FFFF98,green=#53FFBC,blue=#80EBFF,pink=#FFCBE6,red=#FF4F5F",
  });
  findController.setViewer(pdfViewer);
  eventBus.on("pagesinit", () => {
    pdfViewer.currentScaleValue = "page-width";
    updateUi();
  });
  eventBus.on("pagechanging", () => updateUi());
  eventBus.on("scalechanging", () => updateUi());
  eventBus.on("updatefindmatchescount", (data) => {
    if (!data || !data.matchesCount) { el.searchCount.textContent = ""; return; }
    const { current, total } = data.matchesCount;
    el.searchCount.textContent = total ? `${current} / ${total}` : "";
  });
  eventBus.on("updatefindcontrolstate", (data) => {
    if (data && data.state === 1) { /* not found */ }
  });
}

async function handleOsOpenFile(filePath) {
  try {
    if (window.puthiflowApi && window.puthiflowApi.readFileBuffer) {
      const data = await window.puthiflowApi.readFileBuffer(filePath);
      const bytes = data && data.buffer ? new Uint8Array(data.buffer) : new Uint8Array(data);
      const name = (data && data.name) ? data.name : (filePath.split(/[\\/]/).pop() || "Document.pdf");
      await loadPdfFromArrayBuffer(bytes, name, filePath);
    }
  } catch (err) {
    console.error("OS open failed:", err);
  }
}

function init() {
  bindUi();
  initViewer();
  initSignaturePad();
  updateUi();
  showEmpty();
  setStatus("Ready");

  // Default font for Unicode/Bangla
  el.fontSelect.value = "Nirmala UI";
  applySelectedFont();

  // Re-apply font when editors are created/changed
  const obs = new MutationObserver(() => {
    if (state.editorMode === "text") applySelectedFont();
  });
  obs.observe(document.body, { childList: true, subtree: true });

  if (window.puthiflowApi && window.puthiflowApi.onOpenPdfFile) {
    window.puthiflowApi.onOpenPdfFile((filePath) => { if (filePath) handleOsOpenFile(filePath); });
  }

  console.log("PuthiFlow renderer ready");
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
else init();
