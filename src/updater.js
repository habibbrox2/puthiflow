// PuthiFlow in-app updater.
//
// The update state machine is deliberately separated from electron-updater so
// it can be unit tested with a fake updater, and so the app still starts
// normally when the updater is unavailable (development runs, unsupported
// platforms, or a missing native dependency).
const UPDATE_EVENT_CHANNEL = "puthiflow:update-event";
const UPDATE_DISABLED_FLAG = "--disable-updates";
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // re-check every 6 hours

const UPDATE_STATUS = Object.freeze({
  IDLE: "idle",
  DISABLED: "disabled",
  CHECKING: "checking",
  AVAILABLE: "available",
  DOWNLOADING: "downloading",
  DOWNLOADED: "downloaded",
  UP_TO_DATE: "up-to-date",
  ERROR: "error",
});

function normalizeVersion(value) {
  return String(value || "").trim().replace(/^v/i, "");
}

function areUpdatesDisabled(argv) {
  return Array.isArray(argv) && argv.includes(UPDATE_DISABLED_FLAG);
}

function errorMessage(err) {
  const raw = err && err.message ? err.message : String(err || "Unknown update error.");
  if (/net::|ENOTFOUND|ECONN|ETIMEDOUT|network/i.test(raw)) {
    return "Could not reach the update server. Check your internet connection and try again.";
  }
  return raw.slice(0, 300);
}

/**
 * @param {object} options
 * @param {object} options.app                Electron app (only getVersion is used)
 * @param {object|null} options.autoUpdater   electron-updater instance, or null
 * @param {object} options.ipcMain            Electron ipcMain
 * @param {Function} options.getWindow        () => BrowserWindow | null
 * @param {boolean} options.isPackaged        true for installed builds
 * @param {object} [options.logger]           console-like logger
 * @param {boolean} [options.autoCheck]       check once shortly after startup
 */
function createUpdater({
  app,
  autoUpdater = null,
  ipcMain,
  getWindow,
  isPackaged = false,
  logger = console,
  autoCheck = false,
}) {
  const currentVersion = normalizeVersion(
    app && typeof app.getVersion === "function" ? app.getVersion() : "0.0.0"
  );
  const enabled = Boolean(isPackaged && autoUpdater && typeof autoUpdater.checkForUpdates === "function");

  let state = {
    status: enabled ? UPDATE_STATUS.IDLE : UPDATE_STATUS.DISABLED,
    currentVersion,
    version: "",
    percent: 0,
    transferred: 0,
    total: 0,
    message: enabled
      ? "Ready to check for updates."
      : "Updates are available in installed builds only.",
    error: "",
    checkedAt: null,
  };
  let checkTimer = null;
  let installTimer = null;

  function snapshot() {
    return { ...state, canCheck: enabled, canDownload: state.status === UPDATE_STATUS.AVAILABLE, canInstall: state.status === UPDATE_STATUS.DOWNLOADED };
  }

  function broadcast() {
    const win = typeof getWindow === "function" ? getWindow() : null;
    if (!win) return;
    if (typeof win.isDestroyed === "function" && win.isDestroyed()) return;
    if (!win.webContents || typeof win.webContents.send !== "function") return;
    try {
      win.webContents.send(UPDATE_EVENT_CHANNEL, snapshot());
    } catch (err) {
      logger.warn?.("Could not broadcast update state:", err);
    }
  }

  function setState(patch) {
    state = { ...state, ...patch };
    broadcast();
    return snapshot();
  }

  function configure() {
    if (!enabled) return;
    try {
      autoUpdater.autoDownload = false;
      autoUpdater.autoInstallOnAppQuit = true;
      autoUpdater.allowPrerelease = false;
    } catch (err) {
      logger.warn?.("Could not configure autoUpdater:", err);
    }
  }

  function check() {
    if (!enabled) {
      return Promise.resolve(
        setState({
          status: UPDATE_STATUS.DISABLED,
          message: "Updates are available in installed builds only.",
        })
      );
    }
    setState({
      status: UPDATE_STATUS.CHECKING,
      message: "Checking for updates…",
      error: "",
      percent: 0,
    });
    return Promise.resolve()
      .then(() => autoUpdater.checkForUpdates())
      .then(() => snapshot())
      .catch((err) => {
        logger.warn?.("Update check failed:", err);
        return setState({
          status: UPDATE_STATUS.ERROR,
          error: errorMessage(err),
          message: "Could not check for updates.",
          checkedAt: Date.now(),
        });
      });
  }

  function download() {
    if (!enabled) {
      return Promise.resolve(snapshot());
    }
    if (state.status !== UPDATE_STATUS.AVAILABLE && state.status !== UPDATE_STATUS.ERROR) {
      return Promise.resolve(snapshot());
    }
    setState({
      status: UPDATE_STATUS.DOWNLOADING,
      message: "Downloading update…",
      percent: 0,
      error: "",
    });
    return Promise.resolve()
      .then(() => autoUpdater.downloadUpdate())
      .then(() => snapshot())
      .catch((err) => {
        logger.warn?.("Update download failed:", err);
        return setState({
          status: UPDATE_STATUS.ERROR,
          error: errorMessage(err),
          message: "The update could not be downloaded.",
        });
      });
  }

  function install() {
    if (!enabled || state.status !== UPDATE_STATUS.DOWNLOADED) {
      return snapshot();
    }
    setState({
      status: UPDATE_STATUS.DOWNLOADED,
      message: "Restarting to install the update…",
    });
    // Give the renderer one tick to paint the "restarting" state.
    installTimer = setTimeout(() => {
      try {
        autoUpdater.quitAndInstall(false, true);
      } catch (err) {
        logger.warn?.("Update install failed:", err);
        setState({
          status: UPDATE_STATUS.ERROR,
          error: errorMessage(err),
          message: "The update could not be installed.",
        });
      }
    }, 250);
    if (installTimer && typeof installTimer.unref === "function") installTimer.unref();
    return snapshot();
  }

  function attachEvents() {
    if (!enabled || typeof autoUpdater.on !== "function") return;

    autoUpdater.on("checking-for-update", () => {
      setState({ status: UPDATE_STATUS.CHECKING, message: "Checking for updates…", error: "" });
    });

    autoUpdater.on("update-available", (info) => {
      setState({
        status: UPDATE_STATUS.AVAILABLE,
        version: normalizeVersion(info && info.version),
        message: `Version ${normalizeVersion(info && info.version)} is available.`,
        error: "",
        checkedAt: Date.now(),
      });
    });

    autoUpdater.on("update-not-available", (info) => {
      setState({
        status: UPDATE_STATUS.UP_TO_DATE,
        version: normalizeVersion(info && info.version),
        message: "You are using the latest version.",
        error: "",
        percent: 0,
        checkedAt: Date.now(),
      });
    });

    autoUpdater.on("download-progress", (progress) => {
      const percent = Math.max(0, Math.min(100, Number(progress && progress.percent) || 0));
      setState({
        status: UPDATE_STATUS.DOWNLOADING,
        percent: Math.round(percent * 10) / 10,
        transferred: Number(progress && progress.transferred) || 0,
        total: Number(progress && progress.total) || 0,
        message: `Downloading update… ${Math.round(percent)}%`,
        error: "",
      });
    });

    autoUpdater.on("update-downloaded", (info) => {
      setState({
        status: UPDATE_STATUS.DOWNLOADED,
        version: normalizeVersion(info && info.version) || state.version,
        percent: 100,
        message: "Update downloaded. Restart PuthiFlow to finish installing.",
        error: "",
      });
    });

    autoUpdater.on("error", (err) => {
      logger.warn?.("Updater error:", err);
      setState({
        status: UPDATE_STATUS.ERROR,
        error: errorMessage(err),
        message: "An update error occurred.",
        checkedAt: Date.now(),
      });
    });
  }

  function registerIpc() {
    if (!ipcMain || typeof ipcMain.handle !== "function") return;
    ipcMain.handle("puthiflow:update-status", () => snapshot());
    ipcMain.handle("puthiflow:update-check", () => check());
    ipcMain.handle("puthiflow:update-download", () => download());
    ipcMain.handle("puthiflow:update-install", () => install());
  }

  function scheduleAutoCheck() {
    if (!enabled || !autoCheck) return;
    checkTimer = setTimeout(() => {
      check();
    }, 4000);
    if (checkTimer && typeof checkTimer.unref === "function") checkTimer.unref();
  }

  configure();
  attachEvents();
  registerIpc();

  return {
    snapshot,
    check,
    download,
    install,
    scheduleAutoCheck,
    dispose() {
      if (checkTimer) clearTimeout(checkTimer);
      if (installTimer) clearTimeout(installTimer);
    },
  };
}

module.exports = {
  CHECK_INTERVAL_MS,
  UPDATE_DISABLED_FLAG,
  UPDATE_EVENT_CHANNEL,
  UPDATE_STATUS,
  areUpdatesDisabled,
  createUpdater,
  normalizeVersion,
};
