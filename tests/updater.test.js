/**
 * @jest-environment node
 *
 * Auto-update state machine tests.
 *
 * electron-updater itself is replaced by a fake emitter, so these tests cover
 * exactly the logic PuthiFlow owns: status transitions, progress clamping,
 * user-consent download, restart-and-install, error messages and the
 * update bridge channels.
 */
const {
  UPDATE_STATUS,
  areUpdatesDisabled,
  CHECK_INTERVAL_MS,
  createUpdater,
  normalizeVersion,
} = require("../src/updater");

function makeAutoUpdater() {
  const handlers = new Map();
  return {
    handlers,
    autoDownload: true,
    autoInstallOnAppQuit: false,
    allowPrerelease: true,
    on: jest.fn((event, callback) => handlers.set(event, callback)),
    checkForUpdates: jest.fn(async () => ({ updateInfo: {} })),
    downloadUpdate: jest.fn(async () => []),
    quitAndInstall: jest.fn(),
    emit(event, payload) {
      const handler = handlers.get(event);
      if (handler) handler(payload);
    },
  };
}

function makeHarness({ isPackaged = true, autoUpdater = makeAutoUpdater(), version = "1.0.0", autoCheck = false } = {}) {
  const channels = new Map();
  const sent = [];
  const ipcMain = { handle: jest.fn((channel, handler) => channels.set(channel, handler)) };
  const window = {
    isDestroyed: () => false,
    webContents: { send: jest.fn((channel, payload) => sent.push({ channel, payload })) },
  };
  const app = { getVersion: () => version };

  const updater = createUpdater({
    app,
    autoUpdater,
    ipcMain,
    getWindow: () => window,
    isPackaged,
    logger: { warn: () => {} },
    autoCheck,
  });

  return { updater, channels, sent, window, autoUpdater };
}

describe("helpers", () => {
  test("normalizes version prefixes", () => {
    expect(normalizeVersion("v1.2.3")).toBe("1.2.3");
    expect(normalizeVersion("1.2.3")).toBe("1.2.3");
    expect(normalizeVersion(null)).toBe("");
  });

  test("recognizes the disable flag anywhere on the command line", () => {
    expect(areUpdatesDisabled(["PuthiFlow.exe", "--disable-updates"])).toBe(true);
    expect(areUpdatesDisabled(["PuthiFlow.exe"])).toBe(false);
    expect(areUpdatesDisabled(null)).toBe(false);
  });
});

describe("disabled environments", () => {
  test("development builds report a disabled state without touching the updater", async () => {
    const autoUpdater = makeAutoUpdater();
    const { updater, channels } = makeHarness({ isPackaged: false, autoUpdater });

    expect(updater.snapshot()).toMatchObject({
      status: UPDATE_STATUS.DISABLED,
      canCheck: false,
      currentVersion: "1.0.0",
    });
    expect(autoUpdater.on).not.toHaveBeenCalled();

    const state = await channels.get("puthiflow:update-check")();
    expect(state.status).toBe(UPDATE_STATUS.DISABLED);
    expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
  });

  test("a missing updater module degrades to disabled", () => {
    const { updater } = makeHarness({ isPackaged: true, autoUpdater: null });
    expect(updater.snapshot().status).toBe(UPDATE_STATUS.DISABLED);
  });
});

describe("update lifecycle", () => {
  test("registers the four update channels", () => {
    const { channels } = makeHarness();
    expect([...channels.keys()].sort()).toEqual([
      "puthiflow:update-check",
      "puthiflow:update-download",
      "puthiflow:update-install",
      "puthiflow:update-status",
    ]);
  });

  test("configures user-consent downloads and disables prereleases", () => {
    const { autoUpdater } = makeHarness();
    expect(autoUpdater.autoDownload).toBe(false);
    expect(autoUpdater.autoInstallOnAppQuit).toBe(true);
    expect(autoUpdater.allowPrerelease).toBe(false);
  });

  test("checks for updates and reports the available version", async () => {
    const { updater, autoUpdater, sent } = makeHarness();

    const pending = updater.check();
    expect(updater.snapshot().status).toBe(UPDATE_STATUS.CHECKING);
    await pending;
    expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);

    autoUpdater.emit("update-available", { version: "v1.4.0" });
    const state = updater.snapshot();
    expect(state).toMatchObject({
      status: UPDATE_STATUS.AVAILABLE,
      version: "1.4.0",
      canDownload: true,
      canInstall: false,
    });
    expect(sent.at(-1).channel).toBe("puthiflow:update-event");
    expect(sent.at(-1).payload.status).toBe(UPDATE_STATUS.AVAILABLE);
  });

  test("clamps and rounds download progress", () => {
    const { updater, autoUpdater } = makeHarness();
    autoUpdater.emit("update-available", { version: "2.0.0" });
    autoUpdater.emit("download-progress", { percent: 42.678, transferred: 100, total: 250 });

    expect(updater.snapshot()).toMatchObject({
      status: UPDATE_STATUS.DOWNLOADING,
      percent: 42.7,
      transferred: 100,
      total: 250,
    });

    autoUpdater.emit("download-progress", { percent: 500 });
    expect(updater.snapshot().percent).toBe(100);

    autoUpdater.emit("download-progress", { percent: -20 });
    expect(updater.snapshot().percent).toBe(0);
  });

  test("only downloads after an update is available", async () => {
    const { updater, autoUpdater } = makeHarness();

    await updater.download();
    expect(autoUpdater.downloadUpdate).not.toHaveBeenCalled();

    autoUpdater.emit("update-available", { version: "1.1.0" });
    await updater.download();
    expect(autoUpdater.downloadUpdate).toHaveBeenCalledTimes(1);
  });

  test("download failure surfaces a retryable error", async () => {
    const { updater, autoUpdater } = makeHarness();
    autoUpdater.emit("update-available", { version: "1.1.0" });
    autoUpdater.downloadUpdate.mockRejectedValueOnce(new Error("net::ERR_INTERNET_DISCONNECTED"));

    const state = await updater.download();
    expect(state.status).toBe(UPDATE_STATUS.ERROR);
    expect(state.error).toMatch(/internet connection/i);
  });

  test("check failure surfaces a friendly offline message", async () => {
    const { updater, autoUpdater } = makeHarness();
    autoUpdater.checkForUpdates.mockRejectedValueOnce(new Error("net::ERR_NAME_NOT_RESOLVED"));

    const state = await updater.check();
    expect(state).toMatchObject({ status: UPDATE_STATUS.ERROR });
    expect(state.error).toMatch(/internet connection/i);
  });

  test("restart and install only runs after a completed download", () => {
    jest.useFakeTimers();
    try {
      const { updater, autoUpdater } = makeHarness();
      autoUpdater.emit("update-available", { version: "1.1.0" });

      updater.install();
      expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();

      autoUpdater.emit("update-downloaded", { version: "1.1.0" });
      expect(updater.snapshot()).toMatchObject({
        status: UPDATE_STATUS.DOWNLOADED,
        percent: 100,
        canInstall: true,
      });

      updater.install();
      expect(updater.snapshot().message).toMatch(/restarting/i);
      jest.advanceTimersByTime(300);
      expect(autoUpdater.quitAndInstall).toHaveBeenCalledWith(false, true);
    } finally {
      jest.useRealTimers();
    }
  });

  test("an up-to-date check is reported without offering a download", () => {
    const { updater, autoUpdater } = makeHarness();
    autoUpdater.emit("update-not-available", { version: "1.0.0" });

    expect(updater.snapshot()).toMatchObject({
      status: UPDATE_STATUS.UP_TO_DATE,
      canDownload: false,
      canInstall: false,
    });
  });

  test("coalesces concurrent update checks into one network request", async () => {
    const { updater, autoUpdater } = makeHarness();
    let resolveCheck;
    autoUpdater.checkForUpdates.mockImplementation(
      () => new Promise((resolve) => { resolveCheck = resolve; })
    );

    const first = updater.check();
    const second = updater.check();
    await Promise.resolve();
    expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
    resolveCheck({ updateInfo: {} });
    await Promise.all([first, second]);
  });

  test("does not allow download from an error state without a fresh availability event", async () => {
    const { updater, autoUpdater } = makeHarness();
    autoUpdater.emit("error", new Error("temporary failure"));

    await updater.download();
    expect(autoUpdater.downloadUpdate).not.toHaveBeenCalled();
    expect(updater.snapshot().status).toBe(UPDATE_STATUS.ERROR);
  });

  test("schedules one startup check and a six-hour interval, then disposes both", async () => {
    jest.useFakeTimers();
    try {
      const { updater, autoUpdater } = makeHarness({ autoCheck: true });
      updater.scheduleAutoCheck();
      updater.scheduleAutoCheck();

      await jest.advanceTimersByTimeAsync(4000);
      expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);

      autoUpdater.emit("update-not-available", { version: "1.0.0" });
      await jest.advanceTimersByTimeAsync(CHECK_INTERVAL_MS);
      expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(2);

      updater.dispose();
      await jest.advanceTimersByTimeAsync(CHECK_INTERVAL_MS * 2);
      expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  test("does not run a periodic check while an update is available or downloading", async () => {
    jest.useFakeTimers();
    let updater;
    try {
      const harness = makeHarness({ autoCheck: true });
      updater = harness.updater;
      const { autoUpdater } = harness;
      updater.scheduleAutoCheck();
      autoUpdater.emit("update-available", { version: "1.1.0" });
      await jest.advanceTimersByTimeAsync(CHECK_INTERVAL_MS + 4000);
      expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
    } finally {
      updater.dispose();
      jest.useRealTimers();
    }
  });

  test("broadcast is skipped when the window is gone", () => {
    const autoUpdater = makeAutoUpdater();
    let windowGone = false;
    const ipcMain = { handle: jest.fn() };
    createUpdater({
      app: { getVersion: () => "1.0.0" },
      autoUpdater,
      ipcMain,
      getWindow: () =>
        windowGone
          ? null
          : {
              isDestroyed: () => true,
              webContents: { send: jest.fn() },
            },
      isPackaged: true,
      logger: { warn: () => {} },
    });

    expect(() => autoUpdater.emit("update-available", { version: "2.0.0" })).not.toThrow();
    windowGone = true;
    expect(() => autoUpdater.emit("download-progress", { percent: 10 })).not.toThrow();
  });
});
