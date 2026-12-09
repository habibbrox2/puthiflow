const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");
const { dialog } = require("electron");

function createWindow() {
  const win = new BrowserWindow({
    title: "PuthiFlow",
    width: 800,
    height: 600,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadFile(path.join(__dirname, "index.html"));
}

// Handle file dialog requests from renderer via preload IPC
ipcMain.handle("puthiflow:open-file-dialog", async (event, options) => {
  const dialogOptions = Object.assign(
    {
      properties: ["openFile"],
      filters: [{ name: "PDF Files", extensions: ["pdf"] }],
    },
    options
  );
  const result = await dialog.showOpenDialog(dialogOptions);
  return result;
});

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});