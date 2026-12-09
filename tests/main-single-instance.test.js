/**
 * @jest-environment node
 *
 * Single-instance behaviour.
 *
 * Lives in its own file because the module must be imported with a failing
 * single-instance lock, which is a different Electron mock than the other
 * main-process suite.
 */

const mockQuit = jest.fn();
const mockWhenReady = jest.fn(() => Promise.resolve());

jest.mock("electron", () => ({
  app: {
    setAppUserModelId: jest.fn(),
    requestSingleInstanceLock: jest.fn(() => false),
    whenReady: (...args) => mockWhenReady(...args),
    quit: (...args) => mockQuit(...args),
    on: jest.fn(),
  },
  BrowserWindow: class {
    static getAllWindows() {
      return [];
    }
  },
  ipcMain: { handle: jest.fn() },
  dialog: {},
  shell: { openExternal: jest.fn() },
}));

test("quits instead of creating a second window when the lock is unavailable", async () => {
  require("../src/main");
  await Promise.resolve();
  expect(mockQuit).toHaveBeenCalled();
  expect(mockWhenReady).not.toHaveBeenCalled();
});

