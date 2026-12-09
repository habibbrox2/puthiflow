const { app, BrowserWindow, ipcMain, dialog, shell } = require("electron");
const path = require("path");
const fs = require("fs");

let mainWindow = null;
let pendingFilePath = null;

function getIconPath() {
  const ico = path.join(__dirname, "..", "assets", "brand", "puthiflow.ico");
  const svg = path.join(__dirname, "..", "assets", "brand", "puthiflow-mark.svg");
  if (fs.existsSync(ico)) return ico;
  return svg;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    title: "PuthiFlow",
    width: 1180,
    height: 800,
    minWidth: 900,
    minHeight: 640,
    icon: getIconPath(),
    backgroundColor: "#E9EDF2",
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
    if (pendingFilePath) {
      mainWindow.webContents.send("puthiflow:open-pdf-file", pendingFilePath);
      pendingFilePath = null;
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.loadFile(path.join(__dirname, "index.html"));

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function getPdfFromArgs(argv) {
  if (!argv || argv.length < 2) return null;
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg || arg.startsWith("-")) continue;
    const lower = arg.toLowerCase();
    if (lower.endsWith(".pdf")) {
      try {
        if (fs.existsSync(arg)) return path.resolve(arg);
      } catch (_) {
        return arg;
      }
    }
  }
  return null;
}

ipcMain.handle("puthiflow:open-file-dialog", async (event, options) => {
  const dialogOptions = Object.assign(
    {
      properties: ["openFile"],
      filters: [{ name: "PDF Files", extensions: ["pdf"] }],
    },
    options || {}
  );
  const result = await dialog.showOpenDialog(mainWindow || undefined, dialogOptions);
  return result;
});

ipcMain.handle("puthiflow:read-file-buffer", async (event, filePath) => {
  if (typeof filePath !== "string" || !filePath.toLowerCase().endsWith(".pdf")) {
    throw new Error("Invalid PDF path");
  }
  const resolved = path.resolve(filePath);
  const data = fs.readFileSync(resolved);
  return { buffer: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), name: path.basename(resolved), path: resolved };
});

ipcMain.handle("puthiflow:save-pdf", async (event, payload) => {
  const { defaultPath, bytes } = payload || {};
  if (!bytes) throw new Error("No PDF data");
  const result = await dialog.showSaveDialog(mainWindow || undefined, {
    title: "Save PDF",
    defaultPath: defaultPath || "document.pdf",
    filters: [{ name: "PDF Files", extensions: ["pdf"] }]
  });
  if (result.canceled || !result.filePath) return { canceled: true };
  const buf = Buffer.from(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes);
  fs.writeFileSync(result.filePath, buf);
  return { canceled: false, filePath: result.filePath };
});

if (process.platform === "win32") {
  app.setAppUserModelId("com.puthiflow.app");
}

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
    } else {
      pendingFilePath = pdfPath;
    }
  });

  app.whenReady().then(() => {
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
