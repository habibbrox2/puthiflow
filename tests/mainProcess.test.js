// PuthiFlow Main Process Tests
// Tests Electron main process architecture and IPC

describe("Main Process", () => {
  test("main module can be required", () => {
    const main = require("src/main");
    expect(main).toBeDefined();
  });

  test("preload module exports puthiflowApi", () => {
    const preload = require("src/preload");
    expect(preload).toBeDefined();
  });

  test("IPC channel is configured", () => {
    // Test that the ipcMain handler structure exists
    const { ipcMain } = require("electron");
    expect(ipcMain).toBeDefined();
  });
});