/**
 * @jest-environment node
 */
import { createModeController, MODE_VIEW, MODE_EDITOR } from "../src/mode-controller.js";

describe("mode controller", () => {
  test("starts in view mode", () => {
    const mc = createModeController();
    expect(mc.getMode()).toBe(MODE_VIEW);
    expect(mc.isEditor()).toBe(false);
  });

  test("toggles view -> editor -> view", () => {
    const seen = [];
    const mc = createModeController({ onModeChange: (m) => seen.push(m) });
    expect(mc.toggleMode()).toBe(MODE_EDITOR);
    expect(mc.isEditor()).toBe(true);
    expect(mc.toggleMode()).toBe(MODE_VIEW);
    expect(seen).toEqual([MODE_EDITOR, MODE_VIEW]);
  });

  test("blocks leaving editor mode when dirty and user cancels", () => {
    const mc = createModeController({
      isDirty: () => true,
      confirm: () => false,
    });
    mc.enterEditorMode();
    expect(mc.getMode()).toBe(MODE_EDITOR);
    expect(mc.enterViewMode()).toBe(MODE_EDITOR);
    expect(mc.getMode()).toBe(MODE_EDITOR);
  });

  test("allows leaving editor mode when dirty and user confirms", () => {
    const mc = createModeController({
      isDirty: () => true,
      confirm: () => true,
    });
    mc.enterEditorMode();
    expect(mc.enterViewMode()).toBe(MODE_VIEW);
  });

  test("force option bypasses dirty guard", () => {
    const mc = createModeController({
      isDirty: () => true,
      confirm: () => false,
    });
    mc.enterEditorMode();
    expect(mc.enterViewMode({ force: true })).toBe(MODE_VIEW);
  });
});
