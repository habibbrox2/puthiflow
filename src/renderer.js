// PuthiFlow Renderer Entry Point
//
// This file bootstraps the PuthiFlow PDF viewer interface.
// It loads pdfjs-dist, connects the preload API, and handles PDF file loading.

import pdfjsLib from "pdfjs-dist";

// Set the pdfjs worker source (required for pdfjs-dist v4)
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.js`;

// Make pdfjsLib available globally for the inline script in index.html
window.pdfjsLib = pdfjsLib;

// Ensure DOM is ready before initializing
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initApp);
} else {
  initApp();
}

function initApp() {
  // Verify the preload API is available
  if (window.puthiflowApi) {
    console.log("PuthiFlow preload API available");

    // Listen for PDF files opened from OS (double-click, "Open with")
    if (window.puthiflowApi.onOpenPdfFile) {
      window.puthiflowApi.onOpenPdfFile(async (filePath) => {
        console.log("Opening PDF from OS:", filePath);
        try {
          const response = await fetch("file:///" + filePath.replace(/\\/g, "/"));
          const arrayBuffer = await response.arrayBuffer();
          const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
          const pdfDoc = await loadingTask.promise;
          window.pdfDoc = pdfDoc;
          window.pdfState = { pageNum: 1, scale: 1.0, rotation: 0, pageCount: pdfDoc.numPages };
          updateStatusUI(1, pdfDoc.numPages, 1.0);
          await renderPage(pdfDoc, 1, 1.0, 0);
          const viewer = document.getElementById("viewer");
          const docViewport = document.getElementById("doc-viewport");
          if (viewer) viewer.classList.remove("empty");
          if (docViewport) docViewport.style.display = "flex";
        } catch (err) {
          console.error("Failed to open PDF from OS:", err);
        }
      });
    }
  } else {
    console.warn("PuthiFlow preload API not available - check preload.js");
  }

  // Log environment info
  console.log("PuthiFlow renderer initialized on", window.location.href);

  // Initialize file picker
  const filePicker = document.getElementById("file-picker");
  if (filePicker) {
    filePicker.addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      await loadPdf(file);
    });
  }

  // Wire up the global openFileDialog function used by index.html
  window.openFileDialog = async () => {
    filePicker.value = "";
    filePicker.click();
  };
}

// Load a PDF file into the viewer
async function loadPdf(file) {
  try {
    // Notify main process (optional logging)
    if (window.puthiflowApi) {
      console.log("Opening file:", file.name);
    }

    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
    const pdfDoc = await loadingTask.promise;

    // Store pdfDoc globally for the viewer
    window.pdfDoc = pdfDoc;

    // Initialize viewer state
    const pageCount = pdfDoc.numPages;
    let pageNum = 1;
    let scale = 1.0;
    let rotation = 0;

    // Store state on window for access by index.html scripts
    window.pdfState = { pageNum, scale, rotation, pageCount };

    // Update status UI
    updateStatusUI(pageNum, pageCount, scale);

    // Render first page
    await renderPage(pdfDoc, pageNum, scale, rotation);

    // Switch from empty state to viewer
    const viewer = document.getElementById("viewer");
    const docViewport = document.getElementById("doc-viewport");
    if (viewer) viewer.classList.remove("empty");
    if (docViewport) docViewport.style.display = "flex";

    console.log("PDF loaded:", file.name, "pages:", pageCount);
  } catch (err) {
    console.error("Failed to load PDF:", err);
    alert("পিডিএফ লোড করতে ব্যর্থ হল: " + err.message);
  }
}

// Render a specific page
async function renderPage(pdfDoc, pageNum, scale, rotation) {
  const page = await pdfDoc.getPage(pageNum);
  const viewport = page.getViewport({ scale: scale, rotation: rotation });

  const canvas = document.getElementById("pdf-canvas");
  if (!canvas) return;

  canvas.height = viewport.height;
  canvas.width = viewport.width;

  const renderContext = {
    canvasContext: canvas.getContext("2d"),
    viewport: viewport,
  };

  const renderTask = page.render(renderContext);
  await renderTask.promise;

  // Update page info
  const pageCurrent = document.getElementById("page-current");
  const pageTotal = document.getElementById("page-total");
  if (pageCurrent) pageCurrent.textContent = pageNum;
  if (pageTotal) pageTotal.textContent = pdfDoc.numPages;

  updateStatusUI(pageNum, pdfDoc.numPages, scale);
}

// Zoom functions exposed globally
window.zoomIn = function () {
  const state = window.pdfState;
  if (!state) return;
  state.scale = Math.min(state.scale + 0.25, 3.0);
  renderPage(window.pdfDoc, state.pageNum, state.scale, state.rotation);
};

window.zoomOut = function () {
  const state = window.pdfState;
  if (!state) return;
  state.scale = Math.max(state.scale - 0.25, 0.5);
  renderPage(window.pdfDoc, state.pageNum, state.scale, state.rotation);
};

window.fitWidth = function () {
  if (!window.pdfDoc || !window.pdfState) return;
  const docViewport = document.getElementById("doc-viewport");
  const viewerWidth = docViewport.clientWidth - 40;
  const page = window.pdfDoc.getPage(window.pdfState.pageNum);
  const viewport = page.getViewport({ scale: 1, rotation: window.pdfState.rotation });
  window.pdfState.scale = viewerWidth / viewport.width;
  renderPage(window.pdfDoc, window.pdfState.pageNum, window.pdfState.scale, window.pdfState.rotation);
};

window.rotateLeft = function () {
  const state = window.pdfState;
  if (!state) return;
  state.rotation = (state.rotation - 90 + 360) % 360;
  renderPage(window.pdfDoc, state.pageNum, state.scale, state.rotation);
};

window.rotateRight = function () {
  const state = window.pdfState;
  if (!state) return;
  state.rotation = (state.rotation + 90) % 360;
  renderPage(window.pdfDoc, state.pageNum, state.scale, state.rotation);
};

window.downloadPdf = function () {
  const canvas = document.getElementById("pdf-canvas");
  if (!canvas) return;
  const link = document.createElement("a");
  link.download = "document.pdf";
  link.href = canvas.toDataURL();
  link.click();
};

window.printPdf = function () {
  window.print();
};

function updateStatusUI(pageNum, pageCount, scale) {
  const zoomDisplay = document.getElementById("zoom-display");
  const statusZoom = document.getElementById("status-zoom");
  const pageCurrent = document.getElementById("page-current");
  const pageTotal = document.getElementById("page-total");

  const zoomPct = Math.round(scale * 100) + "%";
  if (zoomDisplay) zoomDisplay.textContent = zoomPct;
  if (statusZoom) statusZoom.textContent = zoomPct;
  if (pageCurrent) pageCurrent.textContent = pageNum;
  if (pageTotal) pageTotal.textContent = pageCount;
}

// Expose loadPdf to the inline script's openFileDialog
window.loadPdf = loadPdf;
