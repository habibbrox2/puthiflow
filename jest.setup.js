/**
 * Global Jest setup.
 *
 * Deliberately minimal: no global pdf.js or Electron mock lives here, because
 * blanket mocks hide real integration failures. Individual suites declare the
 * exact mocks they need.
 */

// jsdom does not implement these; pdf.js / the renderer touch them indirectly.
if (typeof window !== "undefined") {
  if (!window.matchMedia) {
    window.matchMedia = () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    });
  }
  if (!window.HTMLCanvasElement.prototype.getContext) {
    window.HTMLCanvasElement.prototype.getContext = () => null;
  }
}

// Silence expected console noise from tests that assert error paths. Any test
// needing to inspect console output re-spies locally.
beforeEach(() => {
  jest.spyOn(console, "warn").mockImplementation(() => {});
});
