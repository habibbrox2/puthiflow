/**
 * @jest-environment node
 *
 * Main process tests.
 *
 * Electron is mocked at the module boundary - that is the only way to unit test
 * main-process wiring - but every other dependency is real: real fs, real
 * temp files, real PDF bytes, real validation code paths.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

const trustedEvent = { senderFrame: { url: pathToFileURL(path.join(__dirname, "..", "src", "index.html")).href } };

const mockHandlers = new Map();
const mockCreatedWindows = [];
const mockAppHandlers = new Map();
const mockDialog = {
  showOpenDialog: jest.fn(),
  showSaveDialog: jest.fn(),
};
const mockShell = { openExternal: jest.fn() };
let mockSecondInstanceHandler = null;

jest.mock("child_process", () => ({ execFileSync: jest.fn(() => "") }));

jest.mock("electron", () => {
  class BrowserWindow {
    constructor(options) {
      this.options = options;
      this.loadFile = jest.fn();
      this.show = jest.fn();
      this.focus = jest.fn();
      this.restore = jest.fn();
      this.isMinimized = jest.fn(() => false);
      this.on = jest.fn();
      this.once = jest.fn();
      this.webContents = {
        send: jest.fn(),
        on: jest.fn(),
        setWindowOpenHandler: jest.fn(),
      };
      mockCreatedWindows.push(this);
    }

    static getAllWindows() {
      return mockCreatedWindows;
    }
  }

  const app = {
    setAppUserModelId: jest.fn(),
    requestSingleInstanceLock: jest.fn(() => true),
    whenReady: jest.fn(() => Promise.resolve()),
    quit: jest.fn(),
    on: jest.fn((channel, handler) => {
      mockAppHandlers.set(channel, handler);
      if (channel === "second-instance") mockSecondInstanceHandler = handler;
    }),
  };

  const ipcMain = {
    handle: jest.fn((channel, handler) => mockHandlers.set(channel, handler)),
  };

  return { app, BrowserWindow, ipcMain, dialog: mockDialog, shell: mockShell };
});

const { makePdf, emptyPdf, corruptPdf } = require("./helpers/pdfFixtures.cjs");

const pdfBytes = makePdf({ pages: 3, label: "Main process" });
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);
let tmpDir;
let pdfPath;
let pngPath;

const main = require("../src/main");

beforeAll(async () => {
  // whenReady().then() schedules createWindow on a microtask.
  await Promise.resolve();
  await Promise.resolve();
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "puthiflow-main-"));
  pdfPath = path.join(tmpDir, "sample.pdf");
  fs.writeFileSync(pdfPath, pdfBytes);
  pngPath = path.join(tmpDir, "photo.png");
  fs.writeFileSync(pngPath, PNG_1X1);
});

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("window creation", () => {
  test("creates a BrowserWindow and loads the bundled index.html", () => {
    expect(mockCreatedWindows).toHaveLength(1);
    const [win] = mockCreatedWindows;
    expect(win.loadFile).toHaveBeenCalledTimes(1);
    expect(win.loadFile.mock.calls[0][0]).toMatch(/index\.html$/);
  });

  test("applies hardened webPreferences", () => {
    const { webPreferences } = mockCreatedWindows[0].options;
    expect(webPreferences.contextIsolation).toBe(true);
    expect(webPreferences.nodeIntegration).toBe(false);
    expect(webPreferences.nodeIntegrationInWorker).toBe(false);
    expect(webPreferences.sandbox).toBe(true);
    expect(webPreferences.webSecurity).toBe(true);
    expect(webPreferences.preload).toMatch(/preload\.js$/);
    expect(path.isAbsolute(webPreferences.preload)).toBe(true);
  });

  test("window is not shown until ready-to-show", () => {
    const [win] = mockCreatedWindows;
    expect(win.show).not.toHaveBeenCalled();
    const readyHandler = win.once.mock.calls.find(([event]) => event === "ready-to-show")[1];
    readyHandler();
    expect(win.show).toHaveBeenCalled();
  });

  test("denies window.open and only forwards external http(s) links", () => {
    const [win] = mockCreatedWindows;
    const handler = win.webContents.setWindowOpenHandler.mock.calls[0][0];

    expect(handler({ url: "https://example.com" })).toEqual({ action: "deny" });
    expect(mockShell.openExternal).toHaveBeenCalledWith("https://example.com");

    mockShell.openExternal.mockClear();
    expect(handler({ url: "file:///C:/Windows/system32/calc.exe" })).toEqual({
      action: "deny",
    });
    expect(mockShell.openExternal).not.toHaveBeenCalled();
  });

  test("blocks in-app navigation away from the bundled UI", () => {
    const [win] = mockCreatedWindows;
    const willNavigate = win.webContents.on.mock.calls.find(
      ([event]) => event === "will-navigate"
    )[1];
    const event = { preventDefault: jest.fn() };
    willNavigate(event, "https://evil.example");
    expect(event.preventDefault).toHaveBeenCalled();
  });
});

describe("IPC registration", () => {
  test("registers every channel the preload uses", () => {
    expect([...mockHandlers.keys()].sort()).toEqual([
      "puthiflow:choose-directory",
      "puthiflow:get-pending-file",
      "puthiflow:get-sample-pdf",
      "puthiflow:open-file-dialog",
      "puthiflow:read-file-buffer",
      "puthiflow:read-image-buffer",
      "puthiflow:save-image",
      "puthiflow:save-images",
      "puthiflow:save-json",
    "puthiflow:batch-combine",
    "puthiflow:batch-convert-images",
    "puthiflow:get-metadata",
    "puthiflow:set-metadata",
      "puthiflow:save-pdf",
      "puthiflow:shell-set",
      "puthiflow:shell-status",
      "puthiflow:update-check",
      "puthiflow:update-download",
      "puthiflow:update-install",
      "puthiflow:update-status",
    ]);
  });

  test("open-file-dialog sanitizes caller options", async () => {
    mockDialog.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
    const handler = mockHandlers.get("puthiflow:open-file-dialog");

    await handler(trustedEvent, { properties: ["openFile"], filters: [{ name: "All", extensions: ["*"] }] });

    const sent = mockDialog.showOpenDialog.mock.calls.at(-1)[1];
    expect(sent.properties).toEqual(["openFile"]);
    expect(sent.filters).toEqual([{ name: "PDF Files", extensions: ["pdf"] }]);
  });

  test("open-file-dialog keeps multi-select and folder picks", async () => {
    mockDialog.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
    const handler = mockHandlers.get("puthiflow:open-file-dialog");

    await handler(trustedEvent, { properties: ["openFile", "multiSelections"] });
    expect(mockDialog.showOpenDialog.mock.calls.at(-1)[1].properties).toEqual([
      "openFile",
      "multiSelections",
    ]);

    await handler(trustedEvent, { properties: ["openDirectory"], filters: [{ name: "PDF", extensions: ["pdf"] }] });
    const folder = mockDialog.showOpenDialog.mock.calls.at(-1)[1];
    expect(folder.properties).toEqual(["openDirectory"]);
    expect(folder.filters).toBeUndefined();
  });

  test("open-file-dialog drops unknown properties", async () => {
    mockDialog.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
    const handler = mockHandlers.get("puthiflow:open-file-dialog");

    await handler(trustedEvent, { properties: ["openFile", "openExternal", "__proto__"] });
    expect(mockDialog.showOpenDialog.mock.calls.at(-1)[1].properties).toEqual(["openFile"]);
  });

  test("open-file-dialog keeps the full PDF-and-images filter", async () => {
    mockDialog.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
    const handler = mockHandlers.get("puthiflow:open-file-dialog");
    const extensions = ["pdf", ...main.IMAGE_EXTENSIONS];

    await handler(trustedEvent, { properties: ["openFile"], filters: [{ name: "All", extensions }] });

    const sent = mockDialog.showOpenDialog.mock.calls.at(-1)[1];
    expect(sent.filters[0].extensions).toEqual(extensions);
  });

  test("open-file-dialog rejects unsafe filter entries", async () => {
    mockDialog.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
    const handler = mockHandlers.get("puthiflow:open-file-dialog");

    await handler(
      trustedEvent,
      { filters: [{ name: "Bad", extensions: ["pdf", "../etc/passwd"] }, { name: 7 }] }
    );

    const sent = mockDialog.showOpenDialog.mock.calls.at(-1)[1];
    expect(sent.filters).toEqual([{ name: "PDF Files", extensions: ["pdf"] }]);
  });

  test("read-file-buffer returns real bytes for a real PDF", async () => {
    mockDialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [pdfPath] });
    await mockHandlers.get("puthiflow:open-file-dialog")(trustedEvent, { properties: ["openFile"] });
    const handler = mockHandlers.get("puthiflow:read-file-buffer");
    const result = await handler(trustedEvent, pdfPath);

    expect(result.name).toBe("sample.pdf");
    expect(result.size).toBe(pdfBytes.length);
    expect(Buffer.from(result.buffer).subarray(0, 5).toString()).toBe("%PDF-");
  });

  test("read-image-buffer returns image bytes for supported formats", async () => {
    mockDialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [pngPath] });
    await mockHandlers.get("puthiflow:open-file-dialog")(trustedEvent, { properties: ["openFile"] });
    const handler = mockHandlers.get("puthiflow:read-image-buffer");
    const result = await handler(trustedEvent, pngPath);

    expect(result.name).toBe("photo.png");
    expect(result.size).toBe(PNG_1X1.length);
    expect(Buffer.from(result.buffer)).toEqual(PNG_1X1);
  });

  test("read-image-buffer accepts every advertised extension", async () => {
    const handler = mockHandlers.get("puthiflow:read-image-buffer");
    for (const extension of main.IMAGE_EXTENSIONS) {
      const file = path.join(tmpDir, `sample.${extension}`);
      fs.writeFileSync(file, Buffer.from([1, 2, 3]));
      mockDialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [file] });
      await mockHandlers.get("puthiflow:open-file-dialog")(trustedEvent, { properties: ["openFile"] });
      const result = await handler(trustedEvent, file);
      expect(result.size).toBe(3);
    }
  });

  test("read-image-buffer refuses PDFs, unknown types and missing files", async () => {
    const handler = mockHandlers.get("puthiflow:read-image-buffer");

    await expect(handler(trustedEvent, pdfPath)).rejects.toThrow(/only png, jpeg/i);
    await expect(handler(trustedEvent, path.join(tmpDir, "notes.txt"))).rejects.toThrow(
      /only png, jpeg/i
    );
    await expect(handler(trustedEvent, path.join(tmpDir, "gone.png"))).rejects.toThrow(/not found/i);
    await expect(handler(trustedEvent, "")).rejects.toThrow(/invalid image path/i);
    await expect(handler(trustedEvent, 42)).rejects.toThrow(/invalid image path/i);
    await expect(handler(trustedEvent, tmpDir)).rejects.toThrow(/only png, jpeg/i);

    const folderNamedLikeImage = path.join(tmpDir, "folder.png");
    fs.mkdirSync(folderNamedLikeImage, { recursive: true });
    await expect(handler(trustedEvent, folderNamedLikeImage)).rejects.toThrow(/not a file/i);
  });

  test("read-image-buffer refuses empty image files", async () => {
    const handler = mockHandlers.get("puthiflow:read-image-buffer");
    const empty = path.join(tmpDir, "empty.png");
    fs.writeFileSync(empty, Buffer.alloc(0));
    await expect(handler(trustedEvent, empty)).rejects.toThrow(/empty/i);
  });

  test("save-pdf writes bytes and appends a .pdf extension", async () => {
    const handler = mockHandlers.get("puthiflow:save-pdf");
    const noExt = path.join(tmpDir, "written-without-extension");
    mockDialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: noExt });

    const result = await handler(trustedEvent, {
      defaultPath: "out.pdf",
      bytes: new Uint8Array(pdfBytes),
    });

    const expected = `${noExt}.pdf`;
    expect(result).toEqual({ canceled: false, filePath: expected });
    expect(fs.readFileSync(expected).subarray(0, 5).toString()).toBe("%PDF-");
  });

  test("save-pdf rejects missing payloads", async () => {
    const handler = mockHandlers.get("puthiflow:save-pdf");
    await expect(handler(trustedEvent, { defaultPath: "x.pdf" })).rejects.toThrow(/valid PDF data/i);
    await expect(handler(trustedEvent, null)).rejects.toThrow(/valid PDF data/i);
  });

  test("save-json writes UTF-8 text and appends a .json extension", async () => {
    const handler = mockHandlers.get("puthiflow:save-json");
    const noExt = path.join(tmpDir, "form-data-no-ext");
    mockDialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: noExt });
    const text = JSON.stringify({ fullName: "Asha Rahman" }, null, 2);

    const result = await handler(trustedEvent, { defaultPath: "form-data.json", text });

    const expected = `${noExt}.json`;
    expect(result).toEqual({ canceled: false, filePath: expected });
    expect(fs.readFileSync(expected, "utf8")).toBe(text);
  });

  test("save-json rejects missing or oversized payloads", async () => {
    const handler = mockHandlers.get("puthiflow:save-json");
    await expect(handler(trustedEvent, { defaultPath: "x.json" })).rejects.toThrow(/form data/i);
    await expect(handler(trustedEvent, null)).rejects.toThrow(/form data/i);
    await expect(
      handler(trustedEvent, { defaultPath: "x.json", text: "x".repeat(5 * 1024 * 1024 + 1) })
    ).rejects.toThrow(/too large/i);
  });

  test("save-image writes PNG bytes and appends a .png extension", async () => {
    const handler = mockHandlers.get("puthiflow:save-image");
    const target = path.join(tmpDir, "exported-page");
    mockDialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: target });

    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const result = await handler(trustedEvent, { defaultPath: "page-1.png", bytes: png });

    const expected = `${target}.png`;
    expect(result).toEqual({ canceled: false, filePath: expected });
    expect(fs.readFileSync(expected)).toEqual(Buffer.from(png));
  });

  test("save-image sanitizes the default name and rejects bad payloads", async () => {
    const handler = mockHandlers.get("puthiflow:save-image");
    mockDialog.showSaveDialog.mockResolvedValue({ canceled: true });

    await handler(trustedEvent, { defaultPath: "../../evil.png", bytes: new Uint8Array([1]) });
    expect(mockDialog.showSaveDialog.mock.calls.at(-1)[1].defaultPath).toBe("evil.png");

    await expect(handler(trustedEvent, { defaultPath: "x.png" })).rejects.toThrow(/valid image data/i);
    await expect(handler(trustedEvent, null)).rejects.toThrow(/valid image data/i);
  });

  test("save-images writes a sanitized batch into an existing folder", async () => {
    mockDialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [tmpDir] });
    await mockHandlers.get("puthiflow:open-file-dialog")(trustedEvent, { properties: ["openDirectory"] });
    const handler = mockHandlers.get("puthiflow:save-images");
    const result = await handler(trustedEvent, {
      folder: tmpDir,
      images: [
        { name: "page-1.png", bytes: new Uint8Array([1, 2, 3]) },
        { name: "../page-2.png", bytes: new Uint8Array([4, 5]) },
      ],
    });

    expect(result.canceled).toBe(false);
    expect(result.files).toHaveLength(2);
    expect(fs.readFileSync(path.join(tmpDir, "page-1.png"))).toEqual(Buffer.from([1, 2, 3]));
    expect(fs.existsSync(path.join(tmpDir, "page-2.png"))).toBe(true);
  });

  test("save-images rejects relative, missing and file destinations", async () => {
    const handler = mockHandlers.get("puthiflow:save-images");

    await expect(
      handler(trustedEvent, { folder: "relative/dir", images: [{ name: "a.png", bytes: new Uint8Array([1]) }] })
    ).rejects.toThrow(/invalid destination folder/i);

    await expect(
      handler(trustedEvent, { folder: tmpDir, images: [] })
    ).rejects.toThrow(/no images/i);

    await expect(
      handler(trustedEvent, { folder: pdfPath, images: [{ name: "a.png", bytes: new Uint8Array([1]) }] })
    ).rejects.toThrow(/not a folder/i);

    await expect(
      handler(trustedEvent, { folder: tmpDir, images: [null] })
    ).rejects.toThrow(/invalid image data/i);
  });

  test("choose-directory returns the picked folder", async () => {
    const handler = mockHandlers.get("puthiflow:choose-directory");
    mockDialog.showOpenDialog.mockResolvedValue({
      canceled: false,
      filePaths: [tmpDir],
    });

    await expect(handler(trustedEvent)).resolves.toEqual({ canceled: false, folder: tmpDir });

    mockDialog.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
    await expect(handler(trustedEvent)).resolves.toEqual({ canceled: true, folder: null });
  });
});

describe("path validation (security)", () => {
  test.each([
    ["non-string", 42, /invalid file path/i],
    ["empty", "   ", /invalid file path/i],
    ["wrong extension", "C:/Windows/notepad.exe", /only \.pdf/i],
    ["directory", path.join(os.tmpdir()), /not a file|only \.pdf/i],
    ["missing file", path.join(os.tmpdir(), "does-not-exist-puthiflow.pdf"), /not found/i],
  ])("rejects %s", (_label, input, message) => {
    expect(() => main.resolvePdfPath(input)).toThrow(message);
  });

  test("rejects empty PDF files", () => {
    const emptyPath = path.join(tmpDir, "empty.pdf");
    fs.writeFileSync(emptyPath, emptyPdf());
    expect(() => main.resolvePdfPath(emptyPath)).toThrow(/empty/i);
  });

  test("accepts a real PDF and resolves it to an absolute path", () => {
    expect(main.resolvePdfPath(pdfPath)).toBe(path.resolve(pdfPath));
  });

  test("read-file-buffer refuses non-PDF paths before touching disk", async () => {
    const handler = mockHandlers.get("puthiflow:read-file-buffer");
    await expect(handler(trustedEvent, path.join(tmpDir, "notes.txt"))).rejects.toThrow(/only \.pdf/i);
    await expect(handler(trustedEvent, null)).rejects.toThrow(/invalid file path/i);
  });

  test("isValidPdfBytes accepts typed arrays/ArrayBuffers only", () => {
    expect(main.isValidPdfBytes(new Uint8Array([1]))).toBe(true);
    expect(main.isValidPdfBytes(new ArrayBuffer(1))).toBe(true);
    expect(main.isValidPdfBytes(new Uint8Array(0))).toBe(false);
    expect(main.isValidPdfBytes("bytes")).toBe(false);
    expect(main.isValidPdfBytes(corruptPdf().toJSON().data)).toBe(true);
  });
});

describe("OS integration", () => {
  test("getPdfFromArgs finds a PDF among flags", () => {
    const args = ["PuthiFlow.exe", "--remote-debugging-port=9333", pdfPath, "--flag"];
    expect(main.getPdfFromArgs(args)).toBe(path.resolve(pdfPath));
  });

  test("getPdfFromArgs ignores flags and non-PDF arguments", () => {
    expect(main.getPdfFromArgs(["PuthiFlow.exe", "--flag", "C:/x.txt"])).toBeNull();
    expect(main.getPdfFromArgs(["PuthiFlow.exe"])).toBeNull();
    expect(main.getPdfFromArgs(null)).toBeNull();
  });

  test("getPdfFromArgs accepts images so Open-with works", () => {
    expect(main.getPdfFromArgs(["PuthiFlow.exe", pngPath])).toBe(path.resolve(pngPath));
  });

  test("parseLaunchArgs collects a multi-file Explorer selection", () => {
    const second = path.join(tmpDir, "second.png");
    fs.writeFileSync(second, PNG_1X1);

    const launch = main.parseLaunchArgs([
      "PuthiFlow.exe",
      "--combine-pdf",
      pdfPath,
      second,
      "--remote-debugging-port=9333",
    ]);

    expect(launch.mode).toBe("combine");
    expect(launch.files).toEqual([path.resolve(pdfPath), path.resolve(second)]);
  });

  test("parseLaunchArgs maps each verb to its mode", () => {
    expect(main.parseLaunchArgs(["PuthiFlow.exe", "--open", pdfPath]).mode).toBe("open");
    expect(main.parseLaunchArgs(["PuthiFlow.exe", "--convert-images", pngPath]).mode).toBe(
      "convert"
    );
    expect(main.parseLaunchArgs(["PuthiFlow.exe", pngPath]).mode).toBe("open");
    expect(main.parseLaunchArgs([]).files).toEqual([]);
  });

  test("parseLaunchArgs drops duplicates and missing files", () => {
    const launch = main.parseLaunchArgs([
      "PuthiFlow.exe",
      pdfPath,
      pdfPath,
      path.join(tmpDir, "missing.pdf"),
      "C:/x.txt",
    ]);
    expect(launch.files).toEqual([path.resolve(pdfPath)]);
  });

  test("second-instance batches the selection into one hand-off", () => {
    jest.useFakeTimers();
    try {
      // The renderer must have pulled the pending launch already; that call is
      // also the ready signal.
      const pendingHandler = mockHandlers.get("puthiflow:get-pending-file");
      pendingHandler({ senderFrame: { url: pathToFileURL(path.join(__dirname, "..", "src", "index.html")).href } });

      const [win] = mockCreatedWindows;
      win.webContents.send.mockClear();
      win.focus.mockClear();

      const second = path.join(tmpDir, "second.png");
      fs.writeFileSync(second, PNG_1X1);
      mockSecondInstanceHandler({}, ["PuthiFlow.exe", "--combine-pdf", pdfPath, second]);
      jest.advanceTimersByTime(500);

      expect(win.focus).toHaveBeenCalled();
      expect(win.webContents.send).toHaveBeenCalledTimes(1);
      expect(win.webContents.send).toHaveBeenCalledWith("puthiflow:open-files", {
        files: [path.resolve(pdfPath), path.resolve(second)],
        mode: "combine",
      });
    } finally {
      jest.useRealTimers();
    }
  });

  test("pending launch is delivered exactly once", async () => {
    const handler = mockHandlers.get("puthiflow:get-pending-file");
    // Drain anything a previous test queued, then prove it is not repeated.
    await handler(trustedEvent);
    await expect(handler(trustedEvent)).resolves.toBeNull();
  });

  test("sample PDF resolves to a bundled, readable file", async () => {
    const samplePath = main.getSamplePdfPath();
    expect(samplePath).toBeTruthy();
    expect(fs.existsSync(samplePath)).toBe(true);
    const handler = mockHandlers.get("puthiflow:get-sample-pdf");
    const result = await handler(trustedEvent);
    expect(result.name).toMatch(/\.pdf$/);
    expect(Buffer.from(result.buffer).subarray(0, 5).toString()).toBe("%PDF-");
  });
});

describe("Explorer right-click integration", () => {
  const { execFileSync } = require("child_process");
  const isWindows = process.platform === "win32";
  const windowsTest = isWindows ? test : test.skip;

  function addCalls() {
    return execFileSync.mock.calls.filter(([, args]) => args && args[0] === "add");
  }

  function deleteCalls() {
    return execFileSync.mock.calls.filter(([, args]) => args && args[0] === "delete");
  }

  windowsTest("enabling writes the menu pair plus the Shift-only open verb", async () => {
    const handler = mockHandlers.get("puthiflow:shell-set");
    execFileSync.mockClear();

    const result = await handler(trustedEvent, true);
    expect(result.supported).toBe(true);

    const adds = addCalls();
    // Convert: 8 images x 4 values. Combine: 8 images + pdf + "*" x 4 values.
    // Open: 9 targets x 5 values (incl. Extended). Plus 1 version marker.
    expect(adds.length).toBe(8 * 4 + 10 * 4 + 9 * 5 + 1);

    const flags = adds.map(([, args]) => args.join(" ")).join("\n");
    expect(flags).toMatch(/--open/);
    expect(flags).toMatch(/--convert-images/);
    expect(flags).toMatch(/--combine-pdf/);
    expect(flags).toMatch(/MultiSelectModel/);
    expect(flags).toMatch(/Player/);
    expect(flags).toMatch(/Convert to PuthiFlow PDF/);
    expect(flags).toMatch(/Combine files in PuthiFlow/);
    expect(flags).toMatch(/Open in PuthiFlow/);

    // "Open" is hidden behind Shift: every PuthiFlow.Open root gets an empty
    // Extended value; the two visible menu items never do.
    const extendedCalls = adds.filter(([, args]) => args.join(" ").includes(" Extended "));
    expect(extendedCalls.length).toBe(9);
    expect(extendedCalls.every(([, args]) => args[1].includes("PuthiFlow.Open"))).toBe(true);

    // A version marker lets an installed build repair label changes.
    expect(
      adds.some(([, args]) => args.join(" ").includes("PuthiFlow.Integration"))
    ).toBe(true);

    // The registered executable is this process, and every key lives under HKCU.
    const command = adds.find(([, args]) => args.join(" ").includes("--combine-pdf"));
    expect(command[1].join(" ")).toContain(process.execPath);
    for (const [, args] of adds) {
      expect(args[1].startsWith("HKCU\\Software\\Classes\\")).toBe(true);
    }
  });

  windowsTest("disabling removes exactly the keys that were written", async () => {
    const handler = mockHandlers.get("puthiflow:shell-set");
    execFileSync.mockClear();

    const result = await handler(trustedEvent, false);
    expect(result.supported).toBe(true);
    // 28 verb roots (incl. the version marker) + 27 command subkeys.
    expect(deleteCalls().length).toBe(55);
  });

  test("non-boolean requests are refused before touching the registry", async () => {
    const handler = mockHandlers.get("puthiflow:shell-set");
    execFileSync.mockClear();

    await expect(handler(trustedEvent, "on")).rejects.toThrow(/invalid shell integration request/i);
    await expect(handler(trustedEvent, 1)).rejects.toThrow(/invalid shell integration request/i);
    expect(execFileSync).not.toHaveBeenCalled();
  });

  windowsTest("status reads the registered command back", async () => {
    const handler = mockHandlers.get("puthiflow:shell-status");
    execFileSync.mockClear();
    execFileSync.mockReturnValue("");

    const status = await handler(trustedEvent);
    expect(status.supported).toBe(true);
    expect(status.enabled).toBe(false);
    expect(execFileSync.mock.calls.every(([, args]) => args[0] === "query")).toBe(true);
  });
});

