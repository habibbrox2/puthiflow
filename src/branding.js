/**
 * PuthiFlow branding + theme helpers (renderer side).
 *
 * The theme is resolved before first paint by branding-init.js (a classic
 * script in <head>); this module owns the fuller logic used by renderer.js:
 * resolve/persist the preference, apply it to <html data-theme>, keep the
 * theme-color metadata in sync, and retire the splash overlay once the
 * renderer is ready.
 *
 * Brand assets (canonical, do not redraw):
 *   - assets/brand/puthiflow-mark.svg        compact placements, favicon source
 *   - assets/brand/puthiflow-logo.svg        wordmark for light surfaces
 *   - assets/brand/puthiflow-logo-dark.svg   wordmark for dark surfaces
 * Paths below are relative to src/index.html, where the renderer runs.
 */

export const THEME_STORAGE_KEY = "puthiflow:theme";
export const THEMES = Object.freeze({ LIGHT: "light", DARK: "dark" });
export const DEFAULT_THEME = THEMES.LIGHT;
export const SPLASH_MIN_MS = 600;
export const SPLASH_SLOW_MS = 12000;

export const LIGHT_WORDMARK = "../assets/brand/puthiflow-logo.svg";
export const DARK_WORDMARK = "../assets/brand/puthiflow-logo-dark.svg";
export const MARK = "../assets/brand/puthiflow-mark.svg";

const THEME_COLORS = Object.freeze({
  light: "#06264D",
  dark: "#04182F",
});

export function isTheme(value) {
  return value === THEMES.LIGHT || value === THEMES.DARK;
}

/** Saved preference wins; otherwise follow the OS, then the light default. */
export function resolveTheme(saved, prefersDark) {
  if (isTheme(saved)) return saved;
  return prefersDark ? THEMES.DARK : THEMES.LIGHT;
}

export function nextTheme(current) {
  return current === THEMES.DARK ? THEMES.LIGHT : THEMES.DARK;
}

/**
 * Wordmark variant for a theme. The navy topbar is a dark surface in both
 * themes, so it always renders HTML text next to the mark; theme-driven
 * wordmark swaps happen on the splash and empty-state surfaces.
 */
export function wordmarkForTheme(theme) {
  return theme === THEMES.DARK ? DARK_WORDMARK : LIGHT_WORDMARK;
}

/** How much longer the splash must stay up (0 when the minimum has elapsed). */
export function splashRemainingMs(startedAt, now, minimumMs = SPLASH_MIN_MS) {
  const start = Number.isFinite(startedAt) ? startedAt : now;
  return Math.max(0, minimumMs - (now - start));
}

function defaultStorage() {
  try {
    return window.localStorage;
  } catch (_) {
    return null;
  }
}

export function getStoredTheme(storage = defaultStorage()) {
  try {
    const value = storage && storage.getItem(THEME_STORAGE_KEY);
    return isTheme(value) ? value : null;
  } catch (_) {
    return null;
  }
}

export function storeTheme(theme, storage = defaultStorage()) {
  if (!isTheme(theme)) return false;
  try {
    if (storage) storage.setItem(THEME_STORAGE_KEY, theme);
    return true;
  } catch (_) {
    return false;
  }
}

export function prefersDarkColor(doc) {
  try {
    return Boolean(
      doc.defaultView &&
        doc.defaultView.matchMedia &&
        doc.defaultView.matchMedia("(prefers-color-scheme: dark)").matches
    );
  } catch (_) {
    return false;
  }
}

/** Applies a theme to <html>: attribute, color-scheme and theme-color metas. */
export function applyTheme(doc, theme) {
  const resolved = isTheme(theme) ? theme : DEFAULT_THEME;
  const root = doc.documentElement;
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;
  const metas = doc.querySelectorAll("meta[name=\"theme-color\"]");
  metas.forEach((meta) => meta.setAttribute("content", THEME_COLORS[resolved]));
  syncThemeButton(doc, resolved);
  return resolved;
}

/** Keeps the topbar toggle honest: label describes the *next* appearance. */
export function syncThemeButton(doc, theme) {
  const button = doc.getElementById("btn-theme");
  if (!button) return;
  const resolved = isTheme(theme) ? theme : doc.documentElement.dataset.theme;
  const isDark = resolved === THEMES.DARK;
  button.setAttribute("aria-pressed", String(isDark));
  button.setAttribute("aria-label", isDark ? "Switch to light theme" : "Switch to dark theme");
  button.title = isDark ? "Light theme" : "Dark theme";
}

/**
 * Initial theme for this load. branding-init.js already resolved it before
 * first paint (and stashed it on window) so the correct logo variant and
 * splash colors are used from the first frame; fall back to storage + OS.
 */
export function applyInitialTheme(doc, storage = defaultStorage()) {
  const view = doc.defaultView || {};
  const initial =
    (typeof view.__puthiflowInitialTheme === "string" && view.__puthiflowInitialTheme) || null;
  const theme = resolveTheme(
    initial || getStoredTheme(storage),
    prefersDarkColor(doc)
  );
  return applyTheme(doc, theme);
}

export function toggleTheme(doc, storage = defaultStorage()) {
  const current = isTheme(doc.documentElement.dataset.theme)
    ? doc.documentElement.dataset.theme
    : resolveTheme(getStoredTheme(storage), prefersDarkColor(doc));
  const next = nextTheme(current);
  storeTheme(next, storage);
  return applyTheme(doc, next);
}

/**
 * Retires the splash overlay once the renderer is ready. Honors a minimum
 * display time so a fast start does not flicker, fades via the .is-hidden
 * class, then detaches it from layout/interaction entirely.
 *
 * Resolves true when a splash was hidden, false when there was none.
 */
export function hideSplash(doc, options = {}) {
  const splash = doc.getElementById("splash");
  if (!splash || splash.classList.contains("is-hidden")) return Promise.resolve(false);

  const view = doc.defaultView || {};
  const startedAt = Number.isFinite(view.__puthiflowSplashStartedAt)
    ? view.__puthiflowSplashStartedAt
    : Date.now();
  const now = typeof options.now === "function" ? options.now : () => Date.now();
  const setTimeoutFn =
    typeof options.setTimeoutFn === "function" ? options.setTimeoutFn : setTimeout;
  const minimumMs = Number.isFinite(options.minimumMs) ? options.minimumMs : SPLASH_MIN_MS;
  const delay = splashRemainingMs(startedAt, now(), minimumMs);

  return new Promise((resolve) => {
    setTimeoutFn(() => {
      splash.classList.add("is-hidden");
      splash.setAttribute("aria-hidden", "true");
      setTimeoutFn(() => {
        splash.hidden = true;
        resolve(true);
      }, 400);
    }, delay);
  });
}
