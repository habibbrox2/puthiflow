// Preload script for PuthiFlow PDF Viewer
//
// This script runs before the renderer process starts.
// It safely exposes selected Electron APIs to the renderer via contextBridge,
// following Electron's best practices for contextIsolation + nodeIntegration: false.
//
// The preload has full Node.js privileges (runs in main world)
// and can use ipcRenderer, dialog, etc. It forwards selected APIs
// to the renderer (renderer world) through contextBridge.

const { contextBridge, ipcRenderer } = require("electron");

// Expose a minimal, securely validated API to the renderer process.
// The renderer accesses these via window.puthiflowApi.

contextBridge.exposeInMainWorld("puthiflowApi", {
  // File dialog API - securely opens file dialog via IPC
  // The main process handles the actual dialog showing
  openFileDialog: async (options = {}) => {
    // Input validation - restrict known option keys
    const validKeys = ["filters", "properties"];
    const sanitizedOptions = {};
    for (const key of Object.keys(options)) {
      if (validKeys.includes(key)) {
        sanitizedOptions[key] = options[key];
      } else {
        console.warn("Invalid openFileDialog option \u0027" + key + "\u0027 ignored");
      }
    }

    return new Promise((resolve, reject) => {
      const channel = "puthiflow:file-dialog";

      // Handle timeout
      const timeoutId = setTimeout(() => {
        ipcRenderer.removeListener(channel + ":result", listener);
        reject(new Error("File dialog timed out"));
      }, 15000);

      const listener = (event, result) => {
        clearTimeout(timeoutId);
        ipcRenderer.removeListener(channel + ":result", listener);
        if (result && result.canceled) {
          resolve({ canceled: true });
        } else {
          resolve(result);
        }
      };

      ipcRenderer.once(channel + ":result", listener);

      // Send IPC to main process
      ipcRenderer.send(channel, sanitizedOptions);
    });
  },

  // Listen for PDF file opened from OS (file association / double-click)
  onOpenPdfFile: (callback) => {
    const handler = (event, filePath) => callback(filePath);
    ipcRenderer.on("puthiflow:open-pdf-file", handler);
    return () => ipcRenderer.removeListener("puthiflow:open-pdf-file", handler);
  }
});