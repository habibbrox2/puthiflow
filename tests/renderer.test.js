/** @jest-environment jsdom */
/**
 * Renderer integration tests.
 *
 * The real `src/index.html` DOM and the real `src/renderer.js` are used; only
 * the pdf.js viewer classes are replaced, because canvas rendering cannot run
 * in jsdom. The fake viewer still enforces pdf.js' hard contract that
 * `#viewerContainer` is absolutely positioned — the exact regression that once
 * broke the whole app.
 */
const fs = require("fs");
const path = require("path");

const mockState = {
  eventBus: null,
  viewer: null,
  docs: [],
  events: [],
  getDocument: jest.fn(),
  openFileCallback: jest.fn((...args) => args),
  updateCallback: jest.fn((...args) => args),
  api: null,
};

// pdf-lib runs as real ES modules inside the app; the structural operations are
// verified separately by tests/pdf-ops.test.js through a real Node runner.
const mockPdfOps = {
  mergePdfs: jest.fn(async () => new Uint8Array([0x25, 0x50, 0x44, 0x46, 1])),
  insertPdfPages: jest.fn(async () => new Uint8Array([0x25, 0x50, 0x44, 0x46, 2])),
  deletePage: jest.fn(async () => new Uint8Array([0x25, 0x50, 0x44, 0x46, 3])),
  replacePage: jest.fn(async () => new Uint8Array([0x25, 0x50, 0x44, 0x46, 4])),
  rotatePage: jest.fn(async () => new Uint8Array([0x25, 0x50, 0x44, 0x46, 5])),
  addImageStamp: jest.fn(async () => new Uint8Array([0x25, 0x50, 0x44, 0x46, 6])),
  imagesToPdf: jest.fn(async (images) =>
    new Uint8Array([0x25, 0x50, 0x44, 0x46, images.length])
  ),
  readFormFields: jest.fn(async () => ({ fields: [], json: {} })),
  flattenForm: jest.fn(async () => new Uint8Array([0x25, 0x50, 0x44, 0x46, 7])),
};

jest.mock("../src/pdf-ops", () => mockPdfOps);

/** Minimal PNG header: enough for the renderer's byte sniffing. */
function PNG_BYTES() {
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);
}

function JPEG_BYTES() {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]);
}

class MockEventBus {
  constructor() {
    this.listeners = new Map();
  }

  on(name, fn) {
    const list = this.listeners.get(name) || [];
    list.push(fn);
    this.listeners.set(name, list);
    return () => {};
  }

  dispatch(name, data) {
    mockState.events.push({ name, data });
    for (const fn of this.listeners.get(name) || []) {
      fn(Object.assign({ source: this }, data));
    }
  }
}

class MockPDFViewer {
  constructor({ container, eventBus, findController, annotationEditorMode }) {
    // Mirrors pdf.js' own constructor guard.
    if (window.getComputedStyle(container).position !== "absolute") {
      throw new Error("The `container` must be absolutely positioned.");
    }
    this.container = container;
    this.eventBus = eventBus;
    this.findController = findController;
    this.initialEditorMode = annotationEditorMode;
    this.annotationEditorUIManager = null;
    this._pagesCount = 0;
    this._pageNumber = 1;
    this._scale = 1;
    mockState.viewer = this;
  }

  setDocument(doc) {
    this._doc = doc;
    this._pagesCount = doc ? doc.numPages : 0;
    this._pageNumber = 1;
    this._scale = 1;
    if (doc) this.eventBus.dispatch("pagesinit", {});
  }

  getPageView(index) {
    return (this._pageViews || [])[index] || null;
  }

  get pagesCount() {
    return this._pagesCount;
  }

  get currentPageNumber() {
    return this._pageNumber;
  }

  set currentPageNumber(value) {
    const max = Math.max(1, this._pagesCount);
    this._pageNumber = Math.min(Math.max(1, Number(value) || 1), max);
    this.eventBus.dispatch("pagechanging", { pageNumber: this._pageNumber });
  }

  get currentScale() {
    return this._scale;
  }

  set currentScale(value) {
    this._scale = value;
    this.eventBus.dispatch("scalechanging", { scale: value });
  }

  set currentScaleValue(value) {
    this._scale = value === "page-width" ? 1.25 : 1;
    this.eventBus.dispatch("scalechanging", { scale: this._scale });
  }

  get annotationEditorMode() {
    return this.editorMode ?? 0;
  }

  set annotationEditorMode({ mode }) {
    if (!this._doc) throw new Error("The AnnotationEditor is not enabled.");
    // Mirror pdf.js' own validation so a missing/renamed mode fails loudly.
    if (![-1, 0, 3, 9, 13, 15].includes(mode)) {
      throw new Error(`Invalid AnnotationEditor mode: ${mode}`);
    }
    if (this.editorMode === mode) return;
    this.editorMode = mode;
    this.eventBus.dispatch("annotationeditormodechanged", { mode });
  }
}

class MockFindController {
  constructor({ eventBus, linkService }) {
    this.eventBus = eventBus;
    this.linkService = linkService;
    this.document = null;
  }

  setDocument(doc) {
    this.document = doc;
  }
}

class MockLinkService {
  setViewer(viewer) {
    this.viewer = viewer;
  }

  setDocument(doc) {
    this.document = doc;
  }
}

jest.mock("../src/vendor/pdfjs/build/pdf.mjs", () => ({
  GlobalWorkerOptions: {},
  AnnotationEditorType: {
    DISABLE: -1,
    NONE: 0,
    FREETEXT: 3,
    HIGHLIGHT: 9,
    STAMP: 13,
    INK: 15,
  },
  getDocument: (...args) => mockState.getDocument(...args),
}));

jest.mock("../src/vendor/pdfjs/web/pdf_viewer.mjs", () => ({
  EventBus: MockEventBus,
  PDFViewer: MockPDFViewer,
  PDFFindController: MockFindController,
  PDFLinkService: MockLinkService,
}));

function makeDoc(numPages) {
  const doc = {
    numPages,
    getPage: jest.fn(async () => ({
      rotate: 0,
      getViewport: (options = {}) => ({
        width: 600,
        height: 800,
        scale: options.scale || 1,
        rotation: options.rotation || 0,
      }),
      getTextContent: jest.fn(async () => ({ items: mockState.textItems || [] })),
    })),
    destroy: jest.fn(async () => {}),
    saveDocument: jest.fn(async () => new Uint8Array([0x25, 0x50, 0x44, 0x46])),
  };
  mockState.docs.push(doc);
  return doc;
}

function bytesForFetch(startByte = 0x25) {
  return { buffer: new Uint8Array([startByte, 0x50, 0x44, 0x46, 1, 2, 3]).buffer, name: "file.pdf" };
}

function flush(times = 4) {
  return new Promise((resolve) => {
    let i = 0;
    const tick = () => (i++ < times ? setTimeout(tick, 0) : resolve());
    tick();
  });
}

function $(id) {
  return document.getElementById(id);
}

function click(id) {
  $(id).dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
}

beforeAll(async () => {
  // jsdom has no real canvas backend; renderer init paints the signature pad.
  const fakeContext = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    lineCap: "",
    lineJoin: "",
    fillRect() {},
    clearRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    drawImage() {},
    fillText() {},
  };
  window.HTMLCanvasElement.prototype.getContext = () => fakeContext;
  // jsdom has no canvas encoder; the renderer falls back to toDataURL.
  window.HTMLCanvasElement.prototype.toBlob = undefined;
  window.HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,AAAA";

  mockState.getDocument.mockImplementation(({ data }) => {
    const looksValid = data && data.length > 3 && data[0] === 0x25;
    return {
      promise: looksValid
        ? Promise.resolve(mockState.nextDoc || makeDoc(2))
        : Promise.reject(new Error("Invalid PDF structure.")),
      destroy: jest.fn(async () => {}),
    };
  });

  const html = fs.readFileSync(path.join(__dirname, "..", "src", "index.html"), "utf8");
  const parsed = new DOMParser().parseFromString(html, "text/html");
  document.head.innerHTML = parsed.head.innerHTML;
  document.body.innerHTML = parsed.body.innerHTML;
  document.querySelectorAll("script").forEach((node) => node.remove());

  mockState.api = {
    openFileDialog: jest.fn(async () => ({ canceled: true, filePaths: [] })),
    readFileBuffer: jest.fn(async () => bytesForFetch()),
    readImageBuffer: jest.fn(async (filePath) => ({
      buffer: mockState.imageBytes || PNG_BYTES(),
      name: String(filePath).split(/[\\/]/).pop(),
    })),
    savePdf: jest.fn(async () => ({ canceled: false, filePath: "C:\\out.pdf" })),
    saveJson: jest.fn(async (defaultPath) => ({ canceled: false, filePath: `C:\\${defaultPath}` })),
    saveImage: jest.fn(async () => ({ canceled: false, filePath: "C:\\page.png" })),
    saveImages: jest.fn(async (folder, images) => ({
      canceled: false,
      folder,
      files: images.map((image) => `${folder}\\${image.name}`),
    })),
    chooseDirectory: jest.fn(async () => ({ canceled: false, folder: "C:\\exports" })),
    getPendingFile: jest.fn(async () => null),
    getSamplePdf: jest.fn(async () => bytesForFetch()),
    getUpdateStatus: jest.fn(async () => ({
      status: "idle",
      currentVersion: "1.0.0",
      version: "",
      percent: 0,
      message: "Ready to check for updates.",
    })),
    checkForUpdates: jest.fn(async () => ({
      status: "up-to-date",
      currentVersion: "1.0.0",
      percent: 0,
      message: "You are using the latest version.",
    })),
    downloadUpdate: jest.fn(async () => ({
      status: "downloading",
      percent: 5,
      currentVersion: "1.0.0",
      message: "Downloading update…",
    })),
    installUpdate: jest.fn(async () => ({
      status: "downloaded",
      percent: 100,
      currentVersion: "1.0.0",
      message: "Restarting to install the update…",
    })),
    onOpenFiles: jest.fn((cb) => {
      mockState.openFileCallback = cb;
      return () => {};
    }),
    getShellIntegration: jest.fn(async () => ({ supported: true, enabled: false })),
    setShellIntegration: jest.fn(async (enabled) => ({ supported: true, enabled })),
    onUpdateEvent: jest.fn((cb) => {
      mockState.updateCallback = cb;
      return () => {};
    }),
  };
  Object.defineProperty(window, "puthiflowApi", {
    value: mockState.api,
    configurable: true,
    writable: true,
  });

  require("../src/renderer.js");
  await flush();
});

describe("startup", () => {
  test("binds the real UI without throwing", () => {
    expect(mockState.viewer).toBeTruthy();
    expect($("status-text").textContent).toBe("Ready");
    expect($("page-total").textContent).toBe("0");
    expect($("empty-state").style.display).toBe("flex");
  });

  test("keeps document controls disabled until a PDF is open", () => {
    for (const id of ["btn-next", "btn-prev", "btn-zoom-in", "btn-save", "btn-close-doc"]) {
      expect($(id).disabled).toBe(true);
    }
    expect($("page-input").disabled).toBe(true);
  });

  test("subscribes to OS hand-off events exactly once", () => {
    expect(mockState.api.onOpenFiles).toHaveBeenCalledTimes(1);
    expect(typeof mockState.openFileCallback).toBe("function");
  });

  test("asks main for any pending file on launch", () => {
    expect(mockState.api.getPendingFile).toHaveBeenCalledTimes(1);
  });
});

describe("workspace mode", () => {
  test("starts in view mode and toggles to editor mode", async () => {
    await openDoc("mode.pdf", 1);
    expect($("mode-indicator").textContent).toMatch(/View mode/i);
    expect($("group-editor-tools").hidden).toBe(true);
    expect($("btn-mode-toggle").getAttribute("aria-pressed")).toBe("false");

    click("btn-mode-toggle");
    await flush();

    expect($("mode-indicator").textContent).toMatch(/Editor mode/i);
    expect($("group-editor-tools").hidden).toBe(false);
    expect($("btn-mode-toggle").getAttribute("aria-pressed")).toBe("true");

    click("btn-mode-toggle");
    await flush();
    expect($("mode-indicator").textContent).toMatch(/View mode/i);
  });

  test("editor tool click auto-enters editor mode", async () => {
    await openDoc("auto-mode.pdf", 1);
    expect($("group-editor-tools").hidden).toBe(true);
    click("tool-text");
    await flush();
    expect($("mode-indicator").textContent).toMatch(/Editor mode/i);
    expect(mockState.viewer.editorMode).toBe(3);
  });
});

describe("document lifecycle", () => {
  test("opening a PDF through the OS path renders and enables controls", async () => {
    mockState.nextDoc = makeDoc(2);
    mockState.openFileCallback({ files: ["C:\\docs\\a.pdf"], mode: "open" });
    await flush();

    expect($("page-total").textContent).toBe("2");
    expect($("page-current").textContent).toBe("1");
    expect($("file-name").textContent).toBe("a.pdf");
    expect($("status-text").textContent).toMatch(/Opened: a\.pdf/);
    expect($("empty-state").style.display).toBe("none");
    expect($("btn-next").disabled).toBe(false);
    expect($("btn-save").disabled).toBe(false);
  });

  test("next/prev navigate and respect boundaries", () => {
    click("btn-next");
    expect($("page-current").textContent).toBe("2");
    expect($("btn-next").disabled).toBe(true);

    click("btn-next");
    expect($("page-current").textContent).toBe("2");

    click("btn-prev");
    expect($("page-current").textContent).toBe("1");
    expect($("btn-prev").disabled).toBe(true);

    click("btn-prev");
    expect($("page-current").textContent).toBe("1");
  });

  test("direct page navigation clamps out-of-range input", () => {
    const input = $("page-input");

    input.value = "2";
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
    expect($("page-current").textContent).toBe("2");

    input.value = "99";
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
    expect($("page-current").textContent).toBe("2");

    input.value = "0";
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
    expect($("page-current").textContent).toBe("1");
  });

  test("zoom in, zoom out and fit width update scale", () => {
    const startScale = mockState.viewer.currentScale;
    click("btn-zoom-in");
    expect($("zoom-label").textContent).toBe(`${Math.round((startScale + 0.1) * 100)}%`);

    click("btn-zoom-out");
    expect($("zoom-label").textContent).toBe(`${Math.round(startScale * 100)}%`);

    click("btn-fit");
    expect(mockState.viewer.currentScale).toBe(1.25);
    expect($("zoom-label").textContent).toBe("125%");
  });

  test("editor tools switch pdf.js annotation editor modes", () => {
    enterEditorMode();
    click("tool-text");
    expect(mockState.viewer.editorMode).toBe(3);
    expect($("status-text").textContent).toMatch(/Text mode/i);

    click("tool-draw");
    expect(mockState.viewer.editorMode).toBe(15);

    click("tool-highlight");
    expect(mockState.viewer.editorMode).toBe(9);

    // pdf.js 4.x has no underline or strikeout editor: both are honest
    // highlight surrogates instead of dead modes.
    click("tool-underline");
    expect(mockState.viewer.editorMode).toBe(9);
    expect($("status-text").textContent).toMatch(/underline/i);
    click("tool-strikeout");
    expect(mockState.viewer.editorMode).toBe(9);
    expect($("status-text").textContent).toMatch(/strikeout/i);

    click("tool-select");
    expect(mockState.viewer.editorMode).toBe(0);
  });

  test("OCR language picker offers Bengali and wakes up in Editor mode", async () => {
    const picker = $("ocr-lang");
    expect([...picker.options].map((option) => option.value)).toEqual([
      "ben+eng",
      "ben",
      "eng",
    ]);
    expect(picker.value).toBe("ben+eng");
    enterEditorMode();
    await flush();
    expect(picker.disabled).toBe(false);
  });

  test("remembers the last picked tool and restores it on the next Editor session", async () => {
    click("tool-draw");
    expect(window.localStorage.getItem("pm-editor-tool")).toBe("draw");

    // Leaving Editor mode resets the active tool, not the saved choice.
    click("btn-mode-toggle");
    await flush();
    expect($("mode-indicator").textContent).toMatch(/View mode/i);

    click("btn-mode-toggle");
    await flush();
    expect($("mode-indicator").textContent).toMatch(/Editor mode/i);
    expect(mockState.viewer.editorMode).toBe(15);

    // Open resets the active tool but keeps the memory for next time.
    await openDoc("remember.pdf", 1);
    expect(window.localStorage.getItem("pm-editor-tool")).toBe("draw");
  });

  test("search dispatches a single, correctly typed find event", () => {
    mockState.events.length = 0;
    $("search-input").value = "hello";
    $("search-input").dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true })
    );

    const findEvents = mockState.events.filter((e) => e.name === "find");
    expect(findEvents).toHaveLength(1);
    expect(findEvents[0].data).toMatchObject({
      type: "find",
      query: "hello",
      findPrevious: false,
    });

    mockState.events.length = 0;
    $("search-input").dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true })
    );
    const again = mockState.events.filter((e) => e.name === "find");
    expect(again).toHaveLength(1);
    expect(again[0].data.type).toBe("findagain");
  });

  test("opening another PDF destroys the previous document", async () => {
    const previous = mockState.viewer._doc;
    mockState.nextDoc = makeDoc(3);
    mockState.openFileCallback({ files: ["C:\\docs\\b.pdf"], mode: "open" });
    await flush();

    expect($("page-total").textContent).toBe("3");
    expect(previous.destroy).toHaveBeenCalled();
  });
});

describe("drag and drop", () => {
  async function dropFile(name, bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 9, 9])) {
    const file = { name, arrayBuffer: async () => bytes.buffer };
    const dataTransfer = { files: [file] };
    const event = new window.Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
    $("viewerContainer").dispatchEvent(event);
    await flush();
  }

  test("a valid PDF drop loads it", async () => {
    mockState.nextDoc = makeDoc(4);
    await dropFile("dropped.pdf");
    expect($("page-total").textContent).toBe("4");
    expect($("file-name").textContent).toBe("dropped.pdf");
  });

  test("a corrupted PDF fails safely and keeps the current document", async () => {
    const before = $("page-total").textContent;
    await dropFile("corrupted.pdf", new Uint8Array([0x00, 0x50, 0x44, 0x46]));
    expect($("status-text").textContent).toMatch(/Failed to open PDF/i);
    expect($("page-total").textContent).toBe(before);
    expect($("status-text").textContent).not.toMatch(/Ready/);
  });

  test("a dropped image becomes a PDF", async () => {
    mockPdfOps.imagesToPdf.mockClear();
    mockState.nextDoc = makeDoc(1);
    await dropFile("dropped.png", PNG_BYTES());
    expect(mockPdfOps.imagesToPdf).toHaveBeenCalledTimes(1);
    expect($("page-total").textContent).toBe("1");
  });

  test("an unsupported drop is rejected with a clear status", async () => {
    await dropFile("notes.txt");
    expect($("status-text").textContent).toMatch(/drop a PDF or an image/i);
  });
});

describe("close document", () => {
  test("close resets the viewer and disables controls", async () => {
    const current = mockState.viewer._doc;
    click("btn-close-doc");
    await flush();

    expect(mockState.viewer._doc).toBeNull();
    expect($("page-total").textContent).toBe("0");
    expect($("empty-state").style.display).toBe("flex");
    expect($("btn-next").disabled).toBe(true);
    expect($("btn-save").disabled).toBe(true);
    expect($("status-text").textContent).toMatch(/closed/i);
    expect(current.destroy).toHaveBeenCalled();
  });

  test("closing with no document is a no-op", async () => {
    click("btn-close-doc");
    await flush();
    expect($("page-total").textContent).toBe("0");
  });
});

async function openDoc(name, pages) {
  mockState.nextDoc = makeDoc(pages);
  mockState.openFileCallback({ files: [`C:\\docs\\${name}`], mode: "open" });
  await flush(6);
}

function enterEditorMode() {
  const btn = document.getElementById("btn-mode-toggle");
  if (btn && btn.getAttribute("aria-pressed") !== "true") btn.click();
}

describe("page operations", () => {
  test("combine PDFs merges every selected file and reloads the viewer", async () => {
    await openDoc("combine.pdf", 1);
    enterEditorMode();
    mockPdfOps.mergePdfs.mockClear();
    mockState.api.readFileBuffer.mockClear();
    mockState.api.openFileDialog.mockResolvedValueOnce({
      canceled: false,
      filePaths: ["C:\\docs\\a.pdf", "C:\\docs\\b.pdf"],
    });
    mockState.nextDoc = makeDoc(3);

    click("menu-merge");
    await flush(12);

    expect(mockState.api.openFileDialog).toHaveBeenCalledWith(
      expect.objectContaining({ properties: ["openFile", "multiSelections"] })
    );
    expect(mockState.api.readFileBuffer).toHaveBeenCalledTimes(2);
    expect(mockPdfOps.mergePdfs).toHaveBeenCalledTimes(1);
    expect(mockPdfOps.mergePdfs.mock.calls[0][1]).toHaveLength(2);
    expect($("page-total").textContent).toBe("3");
    expect($("file-name").textContent).toBe("combine.pdf");
    expect($("file-name").classList.contains("dirty")).toBe(true);
  });

  test("insert pages asks for a position and inserts after the current page", async () => {
    await openDoc("insert.pdf", 2);
    enterEditorMode();
    mockPdfOps.insertPdfPages.mockClear();
    mockState.api.openFileDialog.mockResolvedValueOnce({
      canceled: false,
      filePaths: ["C:\\docs\\extra.pdf"],
    });
    mockState.nextDoc = makeDoc(4);

    click("menu-insert");
    await flush(4);
    expect($("choice-modal").classList.contains("open")).toBe(true);

    click("choice-ok");
    await flush(12);

    expect(mockPdfOps.insertPdfPages).toHaveBeenCalledTimes(1);
    const [, , index] = mockPdfOps.insertPdfPages.mock.calls[0];
    expect(index).toBe(1); // after page 1
    expect($("page-total").textContent).toBe("4");
  });

  test("insert pages can append at the end", async () => {
    await openDoc("append.pdf", 2);
    mockPdfOps.insertPdfPages.mockClear();
    mockState.api.openFileDialog.mockResolvedValueOnce({
      canceled: false,
      filePaths: ["C:\\docs\\extra.pdf"],
    });
    mockState.nextDoc = makeDoc(5);

    click("menu-insert");
    await flush(4);
    const radios = $("choice-options").querySelectorAll("input[name=\"choice-option\"]");
    radios[2].checked = true;
    click("choice-ok");
    await flush(12);

    const [, , index] = mockPdfOps.insertPdfPages.mock.calls[0];
    expect(index).toBe(2);
    expect($("page-total").textContent).toBe("5");
  });

  test("replace page swaps in the first page of another PDF", async () => {
    await openDoc("replace.pdf", 2);
    enterEditorMode();
    mockPdfOps.replacePage.mockClear();
    mockState.api.openFileDialog.mockResolvedValueOnce({
      canceled: false,
      filePaths: ["C:\\docs\\replacement.pdf"],
    });
    mockState.nextDoc = makeDoc(2);

    click("menu-replace");
    await flush(4);
    click("choice-ok");
    await flush(12);

    expect(mockPdfOps.replacePage).toHaveBeenCalledTimes(1);
    expect(mockPdfOps.replacePage.mock.calls[0][1]).toBe(0);
    expect($("page-total").textContent).toBe("2");
  });

  test("delete page confirms first, then removes the current page", async () => {
    await openDoc("delete.pdf", 3);
    enterEditorMode();
    mockPdfOps.deletePage.mockClear();
    mockState.nextDoc = makeDoc(2);

    click("menu-delete");
    await flush(4);
    expect($("choice-modal").classList.contains("open")).toBe(true);
    expect($("choice-title").textContent).toMatch(/Delete page 1/i);

    click("choice-ok");
    await flush(12);

    expect(mockPdfOps.deletePage).toHaveBeenCalledWith(expect.any(Uint8Array), 0);
    expect($("page-total").textContent).toBe("2");
  });

  test("cancelling the delete confirmation changes nothing", async () => {
    await openDoc("keep.pdf", 2);
    mockPdfOps.deletePage.mockClear();

    click("menu-delete");
    await flush(4);
    click("choice-cancel");
    await flush(6);

    expect(mockPdfOps.deletePage).not.toHaveBeenCalled();
    expect($("page-total").textContent).toBe("2");
    expect($("choice-modal").classList.contains("open")).toBe(false);
  });

  test("rotate page rotates the current page by 90 degrees", async () => {
    await openDoc("rotate.pdf", 2);
    enterEditorMode();
    mockPdfOps.rotatePage.mockClear();
    mockState.nextDoc = makeDoc(2);

    click("menu-rotate");
    await flush(12);

    expect(mockPdfOps.rotatePage).toHaveBeenCalledWith(expect.any(Uint8Array), 0, 90);
  });

  test("structural actions stay disabled without a document", async () => {
    click("btn-close-doc");
    await flush(4);
    expect($("menu-delete").disabled).toBe(true);
    expect($("menu-merge").disabled).toBe(true);
    expect($("side-export").disabled).toBe(true);
  });
});

describe("image export", () => {
  function stubPageRender(doc) {
    doc.getPage.mockResolvedValue({
      getViewport: () => ({ width: 120, height: 160 }),
      render: () => ({ promise: Promise.resolve(), cancel: () => {} }),
    });
  }

  test("exports the current page as a PNG", async () => {
    await openDoc("export.pdf", 2);
    stubPageRender(mockState.viewer._doc);
    mockState.api.saveImage.mockClear();

    click("menu-export-image");
    await flush(12);

    expect(mockState.api.saveImage).toHaveBeenCalledTimes(1);
    const [name, bytes] = mockState.api.saveImage.mock.calls[0];
    expect(name).toBe("export-page-1.png");
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.byteLength).toBeGreaterThan(0);
  });

  test("exports every page into a chosen folder", async () => {
    await openDoc("bulk.pdf", 2);
    stubPageRender(mockState.viewer._doc);
    mockState.api.saveImages.mockClear();
    mockState.api.chooseDirectory.mockClear();

    click("menu-export-all");
    await flush(16);

    expect(mockState.api.chooseDirectory).toHaveBeenCalledTimes(1);
    expect(mockState.api.saveImages).toHaveBeenCalledTimes(1);
    const [folder, images] = mockState.api.saveImages.mock.calls[0];
    expect(folder).toBe("C:\\exports");
    expect(images).toHaveLength(2);
    expect(images[0].name).toBe("bulk-page-001.png");
    expect(images[1].name).toBe("bulk-page-002.png");
  });
});

describe("images to PDF", () => {
  test("the menu entry works without an open document", () => {
    click("btn-close-doc");
    expect($("menu-images-to-pdf").disabled).toBe(false);
    expect($("side-images").disabled).toBe(false);
    expect($("btn-images-empty")).not.toBeNull();
  });

  test("converts a PNG into a new PDF and marks it unsaved", async () => {
    mockPdfOps.imagesToPdf.mockClear();
    mockState.imageBytes = PNG_BYTES();
    mockState.api.openFileDialog.mockResolvedValueOnce({
      canceled: false,
      filePaths: ["C:\\pics\\holiday.png"],
    });
    mockState.nextDoc = makeDoc(1);

    click("menu-images-to-pdf");
    await flush(12);

    expect(mockState.api.openFileDialog).toHaveBeenCalledWith(
      expect.objectContaining({ properties: ["openFile", "multiSelections"] })
    );
    expect(mockState.api.readImageBuffer).toHaveBeenCalledWith("C:\\pics\\holiday.png");
    expect(mockPdfOps.imagesToPdf).toHaveBeenCalledTimes(1);

    const images = mockPdfOps.imagesToPdf.mock.calls[0][0];
    expect(images).toHaveLength(1);
    expect(images[0].mimeType).toBe("image/png");
    expect($("file-name").textContent).toBe("holiday.pdf");
    expect($("page-total").textContent).toBe("1");
    expect($("file-name").classList.contains("dirty")).toBe(true);
  });

  test("passes JPEG bytes through without re-encoding", async () => {
    mockPdfOps.imagesToPdf.mockClear();
    mockState.imageBytes = JPEG_BYTES();
    mockState.api.openFileDialog.mockResolvedValueOnce({
      canceled: false,
      filePaths: ["C:\\pics\\scan.jpeg"],
    });
    mockState.nextDoc = makeDoc(1);

    click("menu-images-to-pdf");
    await flush(12);

    const [images] = mockPdfOps.imagesToPdf.mock.calls[0];
    expect(images[0].mimeType).toBe("image/jpeg");
    expect(Array.from(images[0].bytes.subarray(0, 2))).toEqual([0xff, 0xd8]);
    expect($("file-name").textContent).toBe("scan.pdf");
  });

  test("decodes WebP/GIF/BMP through a canvas and embeds PNG", async () => {
    mockPdfOps.imagesToPdf.mockClear();
    mockState.imageBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 5]);
    const close = jest.fn();
    const originalCreateImageBitmap = window.createImageBitmap;
    window.createImageBitmap = jest.fn(async () => ({ width: 8, height: 6, close }));

    try {
      mockState.api.openFileDialog.mockResolvedValueOnce({
        canceled: false,
        filePaths: ["C:\\whatsapp\\sticker.webp"],
      });
      mockState.nextDoc = makeDoc(1);

      click("menu-images-to-pdf");
      await flush(12);

      expect(window.createImageBitmap).toHaveBeenCalledTimes(1);
      expect(close).toHaveBeenCalled();
      const [images] = mockPdfOps.imagesToPdf.mock.calls[0];
      expect(images[0].mimeType).toBe("image/png");
      expect($("file-name").textContent).toBe("sticker.pdf");
    } finally {
      window.createImageBitmap = originalCreateImageBitmap;
    }
  });

  test("converts several images into one PDF", async () => {
    mockPdfOps.imagesToPdf.mockClear();
    mockState.imageBytes = PNG_BYTES();
    mockState.api.openFileDialog.mockResolvedValueOnce({
      canceled: false,
      filePaths: ["C:\\pics\\1.png", "C:\\pics\\2.png", "C:\\pics\\3.png"],
    });
    mockState.nextDoc = makeDoc(3);

    click("menu-images-to-pdf");
    await flush(16);

    const [images] = mockPdfOps.imagesToPdf.mock.calls[0];
    expect(images).toHaveLength(3);
    expect($("page-total").textContent).toBe("3");
    expect($("file-name").textContent).toBe("1.pdf");
  });

  test("saving a converted PDF suggests its own file name", async () => {
    mockState.imageBytes = PNG_BYTES();
    mockState.api.openFileDialog.mockResolvedValueOnce({
      canceled: false,
      filePaths: ["C:\\pics\\invoice.png"],
    });
    mockState.nextDoc = makeDoc(1);

    click("menu-images-to-pdf");
    await flush(12);

    mockState.api.savePdf.mockClear();
    click("btn-save");
    await flush(8);

    expect(mockState.api.savePdf.mock.calls[0][0]).toBe("invoice.pdf");
  });

  test("saving an opened PDF still suggests an edited copy", async () => {
    mockState.nextDoc = makeDoc(2);
    mockState.openFileCallback({ files: ["C:\\docs\\original.pdf"], mode: "open" });
    await flush(6);

    mockState.api.savePdf.mockClear();
    click("btn-save");
    await flush(8);

    expect(mockState.api.savePdf.mock.calls[0][0]).toBe("original-edited.pdf");
  });

  test("refuses formats the browser cannot decode, without reading them", async () => {
    mockState.api.readImageBuffer.mockClear();
    mockState.api.openFileDialog.mockResolvedValueOnce({
      canceled: false,
      filePaths: ["C:\\pics\\photo.heic"],
    });

    click("menu-images-to-pdf");
    await flush(6);

    expect(mockState.api.readImageBuffer).not.toHaveBeenCalled();
    expect($("toast").textContent).toMatch(/cannot decode/i);
  });

  test("reports an error when the image data itself is broken", async () => {
    mockState.imageBytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    mockState.api.openFileDialog.mockResolvedValueOnce({
      canceled: false,
      filePaths: ["C:\\pics\\broken.png"],
    });

    click("menu-images-to-pdf");
    await flush(10);

    expect($("status-text").textContent).toMatch(/image import failed/i);
    expect($("loading").classList.contains("on")).toBe(false);
  });
});

describe("Windows shell hand-off", () => {
  test("several images from Explorer become one PDF", async () => {
    mockPdfOps.imagesToPdf.mockClear();
    mockState.api.readImageBuffer.mockClear();
    mockState.imageBytes = PNG_BYTES();
    mockState.nextDoc = makeDoc(2);

    mockState.openFileCallback({
      files: ["C:\\pics\\a.png", "C:\\pics\\b.png"],
      mode: "convert",
    });
    await flush(14);

    expect(mockState.api.readImageBuffer).toHaveBeenCalledTimes(2);
    const [images] = mockPdfOps.imagesToPdf.mock.calls[0];
    expect(images).toHaveLength(2);
    expect($("page-total").textContent).toBe("2");
  });

  test("combine merges a PDF and an image into one document", async () => {
    mockPdfOps.imagesToPdf.mockClear();
    mockPdfOps.mergePdfs.mockClear();
    mockState.api.readFileBuffer.mockClear();
    mockState.api.readImageBuffer.mockClear();
    mockState.imageBytes = PNG_BYTES();
    mockState.nextDoc = makeDoc(4);

    mockState.openFileCallback({
      files: ["C:\\docs\\report.pdf", "C:\\pics\\cover.png"],
      mode: "combine",
    });
    await flush(16);

    expect(mockState.api.readFileBuffer).toHaveBeenCalledWith("C:\\docs\\report.pdf");
    expect(mockState.api.readImageBuffer).toHaveBeenCalledWith("C:\\pics\\cover.png");
    expect(mockPdfOps.imagesToPdf).toHaveBeenCalledTimes(1);
    expect(mockPdfOps.mergePdfs).toHaveBeenCalledTimes(1);
    expect($("page-total").textContent).toBe("4");
    expect($("file-name").textContent).toBe("combined.pdf");
    expect($("file-name").classList.contains("dirty")).toBe(true);
  });

  test("combine merges several PDFs without converting anything", async () => {
    mockPdfOps.mergePdfs.mockClear();
    mockPdfOps.imagesToPdf.mockClear();
    mockState.nextDoc = makeDoc(6);

    mockState.openFileCallback({
      files: ["C:\\docs\\a.pdf", "C:\\docs\\b.pdf"],
      mode: "combine",
    });
    await flush(14);

    expect(mockPdfOps.imagesToPdf).not.toHaveBeenCalled();
    expect(mockPdfOps.mergePdfs).toHaveBeenCalledTimes(1);
    expect($("page-total").textContent).toBe("6");
  });

  test("combine ignores files that are neither PDF nor supported images", async () => {
    mockPdfOps.mergePdfs.mockClear();
    mockState.nextDoc = makeDoc(3);

    mockState.openFileCallback({
      files: ["C:\\docs\\a.pdf", "C:\\pics\\b.png", "C:\\notes.txt", "C:\\app.exe"],
      mode: "combine",
    });
    await flush(14);

    expect(mockPdfOps.mergePdfs).toHaveBeenCalledTimes(1);
    expect($("page-total").textContent).toBe("3");
  });

  test("Open with several PDFs opens the first and explains why", async () => {
    mockState.nextDoc = makeDoc(2);
    mockState.openFileCallback({
      files: ["C:\\docs\\first.pdf", "C:\\docs\\second.pdf"],
      mode: "open",
    });
    await flush(10);

    expect($("file-name").textContent).toBe("first.pdf");
    expect($("toast").textContent).toMatch(/opened the first/i);
  });

  test("the sidebar toggle adds and removes the right-click menu", async () => {
    expect($("side-shell-label").textContent).toBe("Right-click menu: off");
    expect($("side-shell").getAttribute("aria-pressed")).toBe("false");

    mockState.api.setShellIntegration.mockClear();
    click("side-shell");
    await flush(6);

    expect(mockState.api.setShellIntegration).toHaveBeenCalledWith(true);
    expect($("side-shell-label").textContent).toBe("Right-click menu: on");
    expect($("side-shell").getAttribute("aria-pressed")).toBe("true");

    click("side-shell");
    await flush(6);

    expect(mockState.api.setShellIntegration).toHaveBeenLastCalledWith(false);
    expect($("side-shell-label").textContent).toBe("Right-click menu: off");
  });

  test("a registry failure is reported instead of claimed as success", async () => {
    mockState.api.setShellIntegration.mockResolvedValueOnce({
      supported: true,
      enabled: false,
      error: "Access is denied.",
    });

    click("side-shell");
    await flush(6);

    expect($("status-text").textContent).toMatch(/access is denied/i);
    expect($("side-shell-label").textContent).toBe("Right-click menu: off");
  });
});

describe("in-app updates", () => {
  test("an available update opens the panel and offers a download", async () => {
    mockState.updateCallback({
      status: "available",
      version: "1.9.0",
      currentVersion: "1.0.0",
      percent: 0,
      message: "Version 1.9.0 is available.",
    });
    await flush(2);

    expect($("update-panel").classList.contains("open")).toBe(true);
    expect($("update-title").textContent).toMatch(/available/i);
    expect($("update-message").textContent).toMatch(/1\.9\.0/);
    expect($("update-action").textContent).toMatch(/download/i);
    expect($("update-dot").hidden).toBe(false);
  });

  test("the action button downloads, then installs after download completes", async () => {
    mockState.api.downloadUpdate.mockClear();
    mockState.api.installUpdate.mockClear();

    mockState.updateCallback({
      status: "available",
      version: "1.9.0",
      currentVersion: "1.0.0",
      percent: 0,
      message: "Version 1.9.0 is available.",
    });
    await flush(2);
    click("update-action");
    await flush(4);
    expect(mockState.api.downloadUpdate).toHaveBeenCalledTimes(1);

    mockState.updateCallback({
      status: "downloaded",
      currentVersion: "1.0.0",
      percent: 100,
      message: "Update downloaded.",
    });
    await flush(2);
    expect($("update-action").textContent).toMatch(/restart/i);
    expect($("update-percent").textContent).toBe("100%");

    click("update-action");
    await flush(4);
    expect(mockState.api.installUpdate).toHaveBeenCalledTimes(1);
  });

  test("download progress drives the progress bar", async () => {
    mockState.updateCallback({
      status: "downloading",
      currentVersion: "1.0.0",
      percent: 42,
      message: "Downloading update… 42%",
    });
    await flush(2);

    expect($("update-progress").hidden).toBe(false);
    expect($("update-fill").style.width).toBe("42%");
    expect($("update-percent").textContent).toBe("42%");
    expect($("update-action").disabled).toBe(true);
  });

  test("update errors are shown with a retry action", async () => {
    mockState.updateCallback({
      status: "error",
      currentVersion: "1.0.0",
      percent: 0,
      message: "Could not check for updates.",
      error: "Could not reach the update server.",
    });
    await flush(2);

    expect($("update-error").hidden).toBe(false);
    expect($("update-error").textContent).toMatch(/update server/i);
    expect($("update-action").textContent).toMatch(/retry/i);
  });

  test("the update panel can be dismissed and reopened", async () => {
    mockState.updateCallback({
      status: "available",
      version: "2.0.0",
      currentVersion: "1.0.0",
      percent: 0,
      message: "Version 2.0.0 is available.",
    });
    await flush(2);
    click("update-close");
    expect($("update-panel").classList.contains("open")).toBe(false);

    click("btn-update");
    await flush(2);
    expect($("update-panel").classList.contains("open")).toBe(true);
  });

  test("installed version is displayed in the top bar", async () => {
    expect($("update-version").textContent).toBe("v1.0.0");
  });
});

describe("edit-text detection", () => {
  test("outlines detected text zones and closes cleanly", async () => {
    await openDoc("text.pdf", 1);
    enterEditorMode();
    await flush(2);

    // The mock viewer does not build page DOM; provide the rendered page and
    // its viewport/text content the way pdf.js would.
    const pageEl = document.createElement("div");
    pageEl.className = "page";
    pageEl.dataset.pageNumber = "1";
    $("viewerContainer").appendChild(pageEl);
    mockState.viewer._pageViews = [
      {
        viewport: {
          width: 600,
          height: 800,
          scale: 1,
          rotation: 0,
          transform: [1, 0, 0, 1, 0, 0],
          rawDims: { pageWidth: 600, pageHeight: 800 },
        },
      },
    ];
    mockState.textItems = [
      { str: "Hello world", width: 80, transform: [10, 0, 0, 10, 20, 760] },
    ];

    click("tool-edittext");
    await flush(8);

    expect($("editor-active-tool").textContent).toMatch(/Edit text/i);
    expect($("text-zone").hidden).toBe(false);
    expect($("text-zone").parentElement).toBe(pageEl);
    expect($("text-zone-boxes").children.length).toBe(1);
    expect($("status-text").textContent).toMatch(/detected text zones/i);

    click("tool-select");
    await flush(2);
    expect($("text-zone").hidden).toBe(true);
    expect($("text-zone-boxes").children.length).toBe(0);
  });

  test("replacement adds a freeText overlay above the original text", async () => {
    await openDoc("replace.pdf", 1);
    enterEditorMode();
    await flush(2);

    const pageEl = document.createElement("div");
    pageEl.className = "page";
    pageEl.dataset.pageNumber = "1";
    $("viewerContainer").appendChild(pageEl);
    mockState.viewer._pageViews = [
      {
        viewport: {
          width: 600,
          height: 800,
          scale: 1,
          rotation: 0,
          transform: [1, 0, 0, 1, 0, 0],
          rawDims: { pageWidth: 600, pageHeight: 800 },
        },
      },
    ];
    mockState.textItems = [
      { str: "Hello world", width: 80, transform: [10, 0, 0, 10, 20, 760] },
    ];

    const editor = {
      editorDiv: { textContent: "" },
      enableEditMode: jest.fn(),
      commit: jest.fn(),
    };
    const layer = {
      div: document.createElement("div"),
      createAndAddNewEditor: jest.fn(() => editor),
    };
    mockState.viewer._layerProperties = {
      annotationEditorUIManager: {
        getLayer: jest.fn(() => layer),
        currentLayer: layer,
      },
    };

    click("tool-edittext");
    await flush(8);
    $("text-zone-boxes").children[0].dispatchEvent(
      new window.MouseEvent("click", { bubbles: true })
    );
    await flush(2);

    expect($("text-zone-toolbar").hidden).toBe(false);
    expect($("text-zone-toolbar").textContent).toMatch(/Hello world/);

    const replace = Array.from($("text-zone-toolbar").querySelectorAll("button")).find(
      (node) => node.textContent === "Replace"
    );
    replace.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    await flush(2);

    const input = $("replace-input");
    expect(input).toBeTruthy();
    input.value = "Replaced line";
    const place = Array.from($("text-zone-toolbar").querySelectorAll("button")).find(
      (node) => node.textContent === "Place overlay"
    );
    place.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    await flush(10);

    expect(layer.createAndAddNewEditor).toHaveBeenCalledTimes(1);
    expect(layer.createAndAddNewEditor.mock.calls[0][0]).toEqual(
      expect.objectContaining({ offsetX: expect.any(Number), offsetY: expect.any(Number) })
    );
    expect(editor.editorDiv.textContent).toBe("Replaced line");
    expect(editor.commit).toHaveBeenCalledTimes(1);
    expect($("status-text").textContent).toMatch(/overlay added/i);

    click("tool-select");
    await flush(2);
  });
});

describe("forms panel", () => {
  const SAMPLE_FIELDS = [
    { name: "fullName", type: "text", label: "Text", page: 1, value: "Asha Rahman", options: null },
    { name: "agree", type: "checkbox", label: "Checkbox", page: 1, value: true, options: null },
    { name: "note", type: "text", label: "Text", page: 2, value: "", options: null },
  ];

  afterEach(() => {
    mockPdfOps.readFormFields.mockResolvedValue({ fields: [], json: {} });
    mockPdfOps.flattenForm.mockClear();
    mockState.api.saveJson.mockClear();
  });

  test("detected fields are listed with type and page", async () => {
    mockPdfOps.readFormFields.mockResolvedValue({
      fields: SAMPLE_FIELDS,
      json: { fullName: "Asha Rahman", agree: true, note: "" },
    });
    await openDoc("form.pdf", 2);
    enterEditorMode();
    click("form-scan");
    await flush(6);

    const list = $("form-field-list");
    expect(list.hidden).toBe(false);
    expect(list.querySelectorAll(".form-field-item")).toHaveLength(3);
    expect(list.textContent).toContain("fullName");
    expect(list.textContent).toContain("Page 2");
    expect($("form-summary").textContent).toMatch(/3 fields found/i);
    expect($("form-export").disabled).toBe(false);
    expect($("form-flatten").disabled).toBe(false);
  });

  test("export writes the current field values as JSON", async () => {
    mockPdfOps.readFormFields.mockResolvedValue({
      fields: SAMPLE_FIELDS,
      json: { fullName: "Asha Rahman", agree: true, note: "" },
    });
    await openDoc("form.pdf", 2);
    enterEditorMode();
    click("form-export");
    await flush(6);

    expect(mockState.api.saveJson).toHaveBeenCalledTimes(1);
    const [defaultPath, text] = mockState.api.saveJson.mock.calls[0];
    expect(defaultPath).toMatch(/-form-data\.json$/);
    expect(JSON.parse(text)).toEqual({ fullName: "Asha Rahman", agree: true, note: "" });
  });

  test("a plain PDF reports no fields and disables export", async () => {
    mockPdfOps.readFormFields.mockResolvedValue({ fields: [], json: {} });
    await openDoc("plain.pdf", 1);
    enterEditorMode();
    click("form-scan");
    await flush(6);

    expect($("form-field-list").hidden).toBe(true);
    expect($("form-summary").textContent).toMatch(/no fillable fields/i);
    expect($("form-export").disabled).toBe(true);
    expect($("form-flatten").disabled).toBe(true);
  });

  test("typing into a live widget marks the document dirty", async () => {
    await openDoc("form.pdf", 2);
    enterEditorMode();
    const layer = document.createElement("div");
    layer.className = "annotationLayer";
    const input = document.createElement("input");
    layer.appendChild(input);
    $("viewerContainer").appendChild(layer);

    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    expect($("status-text").textContent).toMatch(/form field updated/i);

    layer.remove();
  });

  test("flatten confirms and runs the structural flatten", async () => {
    mockPdfOps.readFormFields.mockResolvedValue({ fields: SAMPLE_FIELDS, json: {} });
    await openDoc("form.pdf", 2);
    enterEditorMode();
    click("form-scan");
    await flush(6);

    click("form-flatten");
    await flush(2);
    click("choice-ok");
    await flush(8);

    expect(mockPdfOps.flattenForm).toHaveBeenCalledTimes(1);
  });
});
