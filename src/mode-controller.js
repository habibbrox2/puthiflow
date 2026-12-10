/**
 * Mode controller for View/Editor separation.
 *
 * Pure state machine: no DOM, no Electron. The renderer wires it to UI.
 * Invariants:
 *   - mode is always "view" or "editor"
 *   - dirty-state guard runs before leaving editor mode
 *   - mode changes are reported via onModeChange callback
 */

export const MODE_VIEW = "view";
export const MODE_EDITOR = "editor";

export function createModeController({
  onModeChange = () => {},
  isDirty = () => false,
  confirm = (message) => {
    if (typeof window !== "undefined" && typeof window.confirm === "function") {
      return window.confirm(message);
    }
    return true;
  },
} = {}) {
  let currentMode = MODE_VIEW;

  function isEditor() {
    return currentMode === MODE_EDITOR;
  }

  function setMode(next, options = {}) {
    const target = next === MODE_EDITOR ? MODE_EDITOR : MODE_VIEW;
    if (target === currentMode) return currentMode;

    if (
      currentMode === MODE_EDITOR &&
      target === MODE_VIEW &&
      !options.force &&
      isDirty()
    ) {
      const ok = confirm(
        "You have unsaved changes. Switch to View mode anyway? (Unsaved edits stay in this session until you close the document.)"
      );
      if (!ok) return currentMode;
    }

    currentMode = target;
    onModeChange(currentMode);
    return currentMode;
  }

  function enterEditorMode() {
    return setMode(MODE_EDITOR);
  }

  function enterViewMode(options) {
    return setMode(MODE_VIEW, options);
  }

  function toggleMode() {
    return isEditor() ? enterViewMode() : enterEditorMode();
  }

  function getMode() {
    return currentMode;
  }

  return {
    enterEditorMode,
    enterViewMode,
    toggleMode,
    getMode,
    isEditor,
    setMode,
  };
}
