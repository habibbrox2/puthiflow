/**
 * @jest-environment node
 *
 * Preload tests.
 *
 * Verifies the security boundary: exactly one frozen API object is exposed and
 * every method validates its arguments before calling IPC.
 */

const mockInvoke = jest.fn();
const mockOn = jest.fn();
const mockRemoveListener = jest.fn();
const mockExpose = jest.fn();

jest.mock("electron", () => ({
  contextBridge: { exposeInMainWorld: (...args) => mockExpose(...args) },
  ipcRenderer: {
    invoke: (...args) => mockInvoke(...args),
    on: (...args) => mockOn(...args),
    removeListener: (...args) => mockRemoveListener(...args),
  },
}));

const { api } = require("../src/preload");

beforeEach(() => {
  mockInvoke.mockReset().mockResolvedValue({ ok: true });
  mockOn.mockReset();
  mockRemoveListener.mockReset();
});

describe("exposed API surface", () => {
  test("exposes exactly one bridge object with a small, explicit surface", () => {
    expect(mockExpose).toHaveBeenCalledTimes(1);
    const [name, exposed] = mockExpose.mock.calls[0];
    expect(name).toBe("puthiflowApi");
    expect(Object.keys(exposed).sort()).toEqual([
      "addOcrTextLayer",
      "checkForUpdates",
      "chooseDirectory",
      "downloadUpdate",
      "getMetadata",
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
      "runOCR",
      "saveImage",
      "saveImages",
      "saveJson",
      "savePdf",
      "setMetadata",
      "setShellIntegration",
    ]);
  });

  test("never exposes Node/Electron internals", () => {
    const exposed = mockExpose.mock.calls[0][1];
    for (const forbidden of ["ipcRenderer", "require", "fs", "path", "process", "shell", "app"]) {
      expect(exposed).not.toHaveProperty(forbidden);
    }
    for (const value of Object.values(exposed)) {
      expect(typeof value).toBe("function");
    }
  });
});

describe("openFileDialog", () => {
  test("forwards only whitelisted option shapes", async () => {
    await api.openFileDialog({
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "PDF", extensions: ["pdf"] }],
      defaultPath: "C:/secrets",
      message: "ignore me",
    });

    expect(mockInvoke).toHaveBeenCalledWith("puthiflow:open-file-dialog", {
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    const [, payload] = mockInvoke.mock.calls[0];
    expect(payload).not.toHaveProperty("defaultPath");
    expect(payload).not.toHaveProperty("message");
  });

  test("tolerates garbage input", async () => {
    await api.openFileDialog("not-an-object");
    expect(mockInvoke).toHaveBeenCalledWith("puthiflow:open-file-dialog", {});
  });
});

describe("readFileBuffer", () => {
  test("forwards a valid path", async () => {
    await api.readFileBuffer("C:\\docs\\file.pdf");
    expect(mockInvoke).toHaveBeenCalledWith("puthiflow:read-file-buffer", "C:\\docs\\file.pdf");
  });

  test("rejects non-string and blank paths without calling IPC", async () => {
    await expect(api.readFileBuffer(null)).rejects.toThrow(/invalid file path/i);
    await expect(api.readFileBuffer("   ")).rejects.toThrow(/invalid file path/i);
    expect(mockInvoke).not.toHaveBeenCalled();
  });
});

describe("savePdf", () => {
  test("forwards bytes and default name", async () => {
    const bytes = new Uint8Array([37, 80, 68, 70]);
    await api.savePdf("out.pdf", bytes);
    expect(mockInvoke).toHaveBeenCalledWith("puthiflow:save-pdf", {
      defaultPath: "out.pdf",
      bytes,
    });
  });

  test("rejects invalid payloads before IPC", async () => {
    await expect(api.savePdf("out.pdf", "not bytes")).rejects.toThrow(/invalid PDF data/i);
    await expect(api.savePdf(123, new Uint8Array([1]))).rejects.toThrow(/invalid default file name/i);
    expect(mockInvoke).not.toHaveBeenCalled();
  });
});

describe("onOpenFiles", () => {
  test("registers, forwards and removes the same listener", () => {
    const callback = jest.fn();
    const dispose = api.onOpenFiles(callback);

    expect(mockOn).toHaveBeenCalledWith("puthiflow:open-files", expect.any(Function));
    const [, handler] = mockOn.mock.calls[0];
    const launch = { files: ["C:\\docs\\a.pdf", "C:\\pics\\b.png"], mode: "combine" };
    handler({ sender: {} }, launch);
    expect(callback).toHaveBeenCalledWith(launch);

    expect(typeof dispose).toBe("function");
    dispose();
    expect(mockRemoveListener).toHaveBeenCalledWith("puthiflow:open-files", handler);
  });

  test("ignores non-function callbacks", () => {
    const dispose = api.onOpenFiles(null);
    expect(mockOn).not.toHaveBeenCalled();
    expect(() => dispose()).not.toThrow();
  });
});

describe("Explorer integration bridge", () => {
  test("getShellIntegration reports the registry state", async () => {
    mockInvoke.mockResolvedValueOnce({ supported: true, enabled: true });
    await expect(api.getShellIntegration()).resolves.toEqual({
      supported: true,
      enabled: true,
    });
    expect(mockInvoke).toHaveBeenCalledWith("puthiflow:shell-status");
  });

  test("setShellIntegration only forwards booleans", async () => {
    await api.setShellIntegration(true);
    expect(mockInvoke).toHaveBeenCalledWith("puthiflow:shell-set", true);

    await expect(api.setShellIntegration("yes")).rejects.toThrow(
      /invalid shell integration request/i
    );
    expect(mockInvoke).toHaveBeenCalledTimes(1);
  });
});

describe("image import bridge", () => {
  test("readImageBuffer forwards a validated path", async () => {
    await api.readImageBuffer("C:\\photos\\a.webp");
    expect(mockInvoke).toHaveBeenCalledWith("puthiflow:read-image-buffer", "C:\\photos\\a.webp");
  });

  test("readImageBuffer rejects paths that are not strings", async () => {
    await expect(api.readImageBuffer("")).rejects.toThrow(/invalid image path/i);
    await expect(api.readImageBuffer(12)).rejects.toThrow(/invalid image path/i);
    expect(mockInvoke).not.toHaveBeenCalled();
  });
});

describe("image export bridge", () => {
  test("saveImage forwards bytes and validates input", async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    await api.saveImage("page.png", bytes);
    expect(mockInvoke).toHaveBeenCalledWith("puthiflow:save-image", {
      defaultPath: "page.png",
      bytes,
    });

    mockInvoke.mockClear();
    await expect(api.saveImage(42, bytes)).rejects.toThrow(/invalid default file name/i);
    await expect(api.saveImage("page.png", "nope")).rejects.toThrow(/invalid image data/i);
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  test("saveImages forwards a validated batch", async () => {
    const images = [{ name: "p1.png", bytes: new Uint8Array([1]) }];
    await api.saveImages("C:\\out", images);
    expect(mockInvoke).toHaveBeenCalledWith("puthiflow:save-images", {
      folder: "C:\\out",
      images,
    });
  });

  test("saveImages rejects malformed batches before IPC", async () => {
    await expect(api.saveImages("", [])).rejects.toThrow(/invalid destination folder/i);
    await expect(api.saveImages("C:\\out", [])).rejects.toThrow(/no images/i);
    await expect(api.saveImages("C:\\out", [{ name: 1, bytes: new Uint8Array([1]) }])).rejects.toThrow(
      /invalid image data/i
    );
    await expect(api.saveImages("C:\\out", [{ name: "a.png", bytes: "x" }])).rejects.toThrow(
      /invalid image data/i
    );
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  test("chooseDirectory asks the main process", async () => {
    await api.chooseDirectory();
    expect(mockInvoke).toHaveBeenCalledWith("puthiflow:choose-directory");
  });
});

describe("auto-update bridge", () => {
  test("forwards every update action to its own channel", async () => {
    await api.getUpdateStatus();
    expect(mockInvoke).toHaveBeenLastCalledWith("puthiflow:update-status");

    await api.checkForUpdates();
    expect(mockInvoke).toHaveBeenLastCalledWith("puthiflow:update-check");

    await api.downloadUpdate();
    expect(mockInvoke).toHaveBeenLastCalledWith("puthiflow:update-download");

    await api.installUpdate();
    expect(mockInvoke).toHaveBeenLastCalledWith("puthiflow:update-install");
  });

  test("onUpdateEvent registers, forwards and removes its listener", () => {
    const callback = jest.fn();
    const dispose = api.onUpdateEvent(callback);

    expect(mockOn).toHaveBeenCalledWith("puthiflow:update-event", expect.any(Function));
    const [, handler] = mockOn.mock.calls[0];
    handler({ sender: {} }, { status: "available", version: "1.2.0" });
    expect(callback).toHaveBeenCalledWith({ status: "available", version: "1.2.0" });

    dispose();
    expect(mockRemoveListener).toHaveBeenCalledWith("puthiflow:update-event", handler);
  });

  test("onUpdateEvent ignores non-function callbacks", () => {
    const dispose = api.onUpdateEvent(undefined);
    expect(mockOn).not.toHaveBeenCalled();
    expect(() => dispose()).not.toThrow();
  });
});


