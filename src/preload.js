const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("puthiflowApi", {
  openFileDialog: async (options = {}) => {
    const validKeys = ["filters", "properties"];
    const sanitizedOptions = {};
    for (const key of Object.keys(options || {})) {
      if (validKeys.includes(key)) {
        sanitizedOptions[key] = options[key];
      }
    }
    return ipcRenderer.invoke("puthiflow:open-file-dialog", sanitizedOptions);
  },

  readFileBuffer: async (filePath) => {
    return ipcRenderer.invoke("puthiflow:read-file-buffer", filePath);
  },

  savePdf: async (defaultPath, bytes) => {
    return ipcRenderer.invoke("puthiflow:save-pdf", { defaultPath, bytes });
  },

  onOpenPdfFile: (callback) => {
    const handler = (_event, filePath) => callback(filePath);
    ipcRenderer.on("puthiflow:open-pdf-file", handler);
    return () => ipcRenderer.removeListener("puthiflow:open-pdf-file", handler);
  }
});
