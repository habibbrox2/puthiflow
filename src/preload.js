const { contextBridge, ipcRenderer } = require("electron");

/**
 * Narrow, explicit renderer API.
 *
 * Nothing here exposes ipcRenderer, fs, path or Electron itself: every method is
 * a fixed channel call with validated arguments. Keep this surface small — it is
 * the only bridge between the sandboxed renderer and the main process.
 */
const api = {
  openFileDialog: async (options = {}) => {
    const safeOptions =
      options && typeof options === "object"
        ? {
            properties: Array.isArray(options.properties) ? options.properties : undefined,
            filters: Array.isArray(options.filters) ? options.filters : undefined,
          }
        : {};
    return ipcRenderer.invoke("puthiflow:open-file-dialog", safeOptions);
  },

  readFileBuffer: async (filePath) => {
    if (typeof filePath !== "string" || filePath.trim() === "") {
      throw new Error("Invalid file path.");
    }
    return ipcRenderer.invoke("puthiflow:read-file-buffer", filePath);
  },

  readImageBuffer: async (filePath) => {
    if (typeof filePath !== "string" || filePath.trim() === "") {
      throw new Error("Invalid image path.");
    }
    return ipcRenderer.invoke("puthiflow:read-image-buffer", filePath);
  },

  savePdf: async (defaultPath, bytes) => {
    if (typeof defaultPath !== "string") {
      throw new Error("Invalid default file name.");
    }
    if (!(bytes instanceof Uint8Array) && !(bytes instanceof ArrayBuffer)) {
      throw new Error("Invalid PDF data.");
    }
    return ipcRenderer.invoke("puthiflow:save-pdf", { defaultPath, bytes });
  },

  saveJson: async (defaultPath, text) => {
    if (typeof defaultPath !== "string") {
      throw new Error("Invalid default file name.");
    }
    if (typeof text !== "string" || text.length === 0) {
      throw new Error("Invalid form data.");
    }
    return ipcRenderer.invoke("puthiflow:save-json", { defaultPath, text });
  },

  runOCR: async (images, options = {}) => {
    if (!Array.isArray(images) || images.length === 0) {
      throw new Error("No page images supplied.");
    }
    const safeImages = images.map((image) => {
      if (!image || !Number.isInteger(image.page) || image.page < 1) {
        throw new Error("Invalid page image.");
      }
      if (
        !(image.bytes instanceof Uint8Array) &&
        !(image.bytes instanceof ArrayBuffer)
      ) {
        throw new Error("Invalid page image data.");
      }
      return { page: image.page, bytes: image.bytes };
    });
    const langs =
      Array.isArray(options.langs) && options.langs.length
        ? options.langs
        : ["ben", "eng"];
    return ipcRenderer.invoke("puthiflow:run-ocr", { images: safeImages, langs });
  },

  addOcrTextLayer: async (bytes, runs) => {
    if (!(bytes instanceof Uint8Array) && !(bytes instanceof ArrayBuffer)) {
      throw new Error("Invalid PDF data.");
    }
    if (!Array.isArray(runs) || runs.length === 0) {
      throw new Error("No OCR text supplied.");
    }
    const safeRuns = runs.map((run) => {
      if (!run || !Number.isInteger(run.page) || run.page < 0) {
        throw new Error("Invalid OCR line.");
      }
      if (typeof run.text !== "string" || !run.text.trim()) {
        throw new Error("Invalid OCR line.");
      }
      return {
        page: run.page,
        x: Number(run.x),
        y: Number(run.y),
        size: Number(run.size),
        width: Number(run.width),
        text: run.text,
      };
    });
    return ipcRenderer.invoke("puthiflow:add-ocr-text-layer", { bytes, runs: safeRuns });
  },

  getMetadata: async (bytes) => {
    if (!(bytes instanceof Uint8Array) && !(bytes instanceof ArrayBuffer)) {
      throw new Error("Invalid PDF data.");
    }
    return ipcRenderer.invoke("puthiflow:get-metadata", { bytes });
  },

  setMetadata: async (bytes, metadata) => {
    if (!(bytes instanceof Uint8Array) && !(bytes instanceof ArrayBuffer)) {
      throw new Error("Invalid PDF data.");
    }
    if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
      throw new Error("Invalid metadata.");
    }
    return ipcRenderer.invoke("puthiflow:set-metadata", { bytes, metadata });
  },

  getPendingFile: async () => {
    return ipcRenderer.invoke("puthiflow:get-pending-file");
  },

  chooseDirectory: async () => {
    return ipcRenderer.invoke("puthiflow:choose-directory");
  },

  saveImage: async (defaultPath, bytes) => {
    if (typeof defaultPath !== "string") {
      throw new Error("Invalid default file name.");
    }
    if (!(bytes instanceof Uint8Array) && !(bytes instanceof ArrayBuffer)) {
      throw new Error("Invalid image data.");
    }
    return ipcRenderer.invoke("puthiflow:save-image", { defaultPath, bytes });
  },

  saveImages: async (folder, images) => {
    if (typeof folder !== "string" || folder.trim() === "") {
      throw new Error("Invalid destination folder.");
    }
    if (!Array.isArray(images) || images.length === 0) {
      throw new Error("No images to export.");
    }
    const safeImages = images.map((image) => {
      if (
        !image ||
        typeof image.name !== "string" ||
        (!(image.bytes instanceof Uint8Array) && !(image.bytes instanceof ArrayBuffer))
      ) {
        throw new Error("Invalid image data.");
      }
      return { name: image.name, bytes: image.bytes };
    });
    return ipcRenderer.invoke("puthiflow:save-images", { folder, images: safeImages });
  },

  getSamplePdf: async () => {
    return ipcRenderer.invoke("puthiflow:get-sample-pdf");
  },

  getShellIntegration: async () => {
    return ipcRenderer.invoke("puthiflow:shell-status");
  },

  setShellIntegration: async (enabled) => {
    if (typeof enabled !== "boolean") {
      throw new Error("Invalid shell integration request.");
    }
    return ipcRenderer.invoke("puthiflow:shell-set", enabled);
  },

  getUpdateStatus: async () => {
    return ipcRenderer.invoke("puthiflow:update-status");
  },

  checkForUpdates: async () => {
    return ipcRenderer.invoke("puthiflow:update-check");
  },

  downloadUpdate: async () => {
    return ipcRenderer.invoke("puthiflow:update-download");
  },

  installUpdate: async () => {
    return ipcRenderer.invoke("puthiflow:update-install");
  },

  onUpdateEvent: (callback) => {
    if (typeof callback !== "function") return () => {};
    const handler = (_event, state) => callback(state);
    ipcRenderer.on("puthiflow:update-event", handler);
    return () => ipcRenderer.removeListener("puthiflow:update-event", handler);
  },

  onOpenFiles: (callback) => {
    if (typeof callback !== "function") return () => {};
    const handler = (_event, launch) => callback(launch);
    ipcRenderer.on("puthiflow:open-files", handler);
    return () => ipcRenderer.removeListener("puthiflow:open-files", handler);
  },
};

contextBridge.exposeInMainWorld("puthiflowApi", api);

module.exports = { api };
