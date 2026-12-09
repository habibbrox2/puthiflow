const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");
const { dialog } = require("electron");

let mainWindow = null;
let pendingFilePath = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    title: "PuthiFlow",
    width: 1100,
    height: 750,
    minWidth: 800,
    minHeight: 600,
    icon: path.join(__dirname, "..", "assets", "brand", "puthiflow-mark.svg"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
    show: false,
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
    if (pendingFilePath) {
      mainWindow.webContents.send("puthiflow:open-pdf-file", pendingFilePath);
      pendingFilePath = null;
    }
  });

  mainWindow.loadFile(path.join(__dirname, "index.html"));

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

// Handle file path from command line (Windows file association)
function getPdfFromArgs(argv) {
  if (!argv || argv.length < 2) return null;
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (arg && arg.toLowerCase().endsWith(".pdf") && !arg.startsWith("-")) {
      return arg;
    }
  }
  return null;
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

// Single instance lock for Windows
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on("second-instance", (event, commandLine) => {
    const pdfPath = getPdfFromArgs(commandLine);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      if (pdfPath) {
        mainWindow.webContents.send("puthiflow:open-pdf-file", pdfPath);
      }
    }
  });

  app.whenReady().then(() => {
    // Check if a PDF was passed as argument
    pendingFilePath = getPdfFromArgs(process.argv);
    createWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});