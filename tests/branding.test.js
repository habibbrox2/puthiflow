/**
 * @jest-environment jsdom
 *
 * Branding/theme rules: preference resolution, persistence, logo variants,
 * splash retirement timing, and the pre-paint init script. The DOM bits use
 * small stubs; the init script is evaluated against the real jsdom document
 * and localStorage.
 */

const fs = require("fs");
const path = require("path");

const {
  DARK_WORDMARK,
  LIGHT_WORDMARK,
  MARK,
  SPLASH_MIN_MS,
  THEME_STORAGE_KEY,
  applyInitialTheme,
  applyTheme,
  getStoredTheme,
  hideSplash,
  isTheme,
  nextTheme,
  resolveTheme,
  splashRemainingMs,
  storeTheme,
  toggleTheme,
  wordmarkForTheme,
} = require("../src/branding.js");

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

function buttonStub() {
  return {
    attrs: {},
    title: "",
    setAttribute(name, value) {
      this.attrs[name] = value;
    },
  };
}

function metaStub() {
  return {
    attrs: {},
    setAttribute(name, value) {
      this.attrs[name] = value;
    },
  };
}

function docStub({ themeButton = buttonStub(), metas = [metaStub()], view = {} } = {}) {
  const doc = {
    documentElement: { dataset: {}, style: {} },
    defaultView: view,
    querySelectorAll: (selector) =>
      selector.includes("theme-color") ? metas : [],
    getElementById: (id) => (id === "btn-theme" ? themeButton : null),
  };
  return { doc, themeButton, metas };
}

describe("theme resolution", () => {
  test("saved preference wins over the OS setting", () => {
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
  });

  test("falls back to the OS preference, then light", () => {
    expect(resolveTheme(null, true)).toBe("dark");
    expect(resolveTheme(undefined, true)).toBe("dark");
    expect(resolveTheme(null, false)).toBe("light");
    expect(resolveTheme("blue", false)).toBe("light");
    expect(resolveTheme(42, true)).toBe("dark");
  });

  test("isTheme accepts only the two theme names", () => {
    expect(isTheme("light")).toBe(true);
    expect(isTheme("dark")).toBe(true);
    expect(isTheme("auto")).toBe(false);
    expect(isTheme(null)).toBe(false);
  });

  test("nextTheme flips both ways", () => {
    expect(nextTheme("light")).toBe("dark");
    expect(nextTheme("dark")).toBe("light");
    expect(nextTheme(undefined)).toBe("dark");
  });
});

describe("logo variants", () => {
  test("light surfaces use the light wordmark, dark surfaces the dark one", () => {
    expect(wordmarkForTheme("light")).toBe(LIGHT_WORDMARK);
    expect(wordmarkForTheme("dark")).toBe(DARK_WORDMARK);
    expect(LIGHT_WORDMARK).toContain("puthiflow-logo.svg");
    expect(DARK_WORDMARK).toContain("puthiflow-logo-dark.svg");
    expect(MARK).toContain("puthiflow-mark.svg");
    expect(wordmarkForTheme("blue")).toBe(LIGHT_WORDMARK);
  });
});

describe("persistence", () => {
  test("stores and reads the preference under the shared key", () => {
    const storage = memoryStorage();
    expect(getStoredTheme(storage)).toBeNull();
    expect(storeTheme("dark", storage)).toBe(true);
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(getStoredTheme(storage)).toBe("dark");
  });

  test("ignores invalid values and broken storage", () => {
    const storage = memoryStorage({ [THEME_STORAGE_KEY]: "neon" });
    expect(getStoredTheme(storage)).toBeNull();
    expect(storeTheme("neon", storage)).toBe(false);

    const broken = {
      getItem() {
        throw new Error("denied");
      },
      setItem() {
        throw new Error("denied");
      },
    };
    expect(getStoredTheme(broken)).toBeNull();
    expect(storeTheme("dark", broken)).toBe(false);
  });
});

describe("applyTheme", () => {
  test("stamps data-theme, color-scheme, meta and the toggle button", () => {
    const { doc, themeButton, metas } = docStub();
    expect(applyTheme(doc, "dark")).toBe("dark");
    expect(doc.documentElement.dataset.theme).toBe("dark");
    expect(doc.documentElement.style.colorScheme).toBe("dark");
    expect(metas[0].attrs.content).toBe("#04182F");
    expect(themeButton.attrs["aria-pressed"]).toBe("true");
    expect(themeButton.attrs["aria-label"]).toBe("Switch to light theme");
  });

  test("unknown themes fall back to light", () => {
    const { doc } = docStub();
    expect(applyTheme(doc, "solarized")).toBe("light");
    expect(doc.documentElement.dataset.theme).toBe("light");
  });
});

describe("applyInitialTheme + toggleTheme", () => {
  test("prefers the pre-paint value stamped by branding-init.js", () => {
    const { doc } = docStub({ view: { __puthiflowInitialTheme: "dark" } });
    const storage = memoryStorage({ [THEME_STORAGE_KEY]: "light" });
    expect(applyInitialTheme(doc, storage)).toBe("dark");
  });

  test("restores the saved preference when no pre-paint value exists", () => {
    const { doc } = docStub();
    const storage = memoryStorage({ [THEME_STORAGE_KEY]: "dark" });
    expect(applyInitialTheme(doc, storage)).toBe("dark");
  });

  test("toggle flips, persists and re-applies", () => {
    const { doc } = docStub();
    const storage = memoryStorage();
    applyTheme(doc, "light");
    expect(toggleTheme(doc, storage)).toBe("dark");
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(toggleTheme(doc, storage)).toBe("light");
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });
});

describe("splash timing", () => {
  test("splashRemainingMs counts down to the minimum display", () => {
    expect(splashRemainingMs(1000, 1000)).toBe(SPLASH_MIN_MS);
    expect(splashRemainingMs(1000, 1300)).toBe(SPLASH_MIN_MS - 300);
    expect(splashRemainingMs(1000, 1000 + SPLASH_MIN_MS)).toBe(0);
    expect(splashRemainingMs(1000, 99999)).toBe(0);
    expect(splashRemainingMs(undefined, 5000)).toBe(SPLASH_MIN_MS);
  });

  test("hideSplash waits out the minimum, then hides and detaches", async () => {
    const classes = new Set();
    const splash = {
      hidden: false,
      attrs: {},
      classList: {
        contains: (name) => classes.has(name),
        add: (name) => classes.add(name),
      },
      setAttribute(name, value) {
        this.attrs[name] = value;
      },
    };
    const timers = [];
    const doc = {
      defaultView: { __puthiflowSplashStartedAt: 900 },
      getElementById: (id) => (id === "splash" ? splash : null),
    };

    const done = hideSplash(doc, {
      now: () => 1000,
      setTimeoutFn: (fn, ms) => {
        timers.push({ fn, ms });
        return timers.length;
      },
    });

    // 100 ms elapsed of the 600 ms minimum -> 500 ms remaining, still visible.
    expect(timers).toHaveLength(1);
    expect(timers[0].ms).toBe(500);
    expect(classes.has("is-hidden")).toBe(false);

    timers[0].fn();
    expect(classes.has("is-hidden")).toBe(true);
    expect(splash.attrs["aria-hidden"]).toBe("true");
    expect(timers).toHaveLength(2);

    timers[1].fn();
    await expect(done).resolves.toBe(true);
    expect(splash.hidden).toBe(true);
  });

  test("hideSplash is a no-op without a splash or when already hidden", async () => {
    const noSplash = { defaultView: {}, getElementById: () => null };
    await expect(hideSplash(noSplash)).resolves.toBe(false);

    const hidden = { classList: { contains: () => true } };
    const doc = { defaultView: {}, getElementById: () => hidden };
    await expect(hideSplash(doc)).resolves.toBe(false);
  });
});

describe("branding-init.js (pre-paint script)", () => {
  const initCode = fs.readFileSync(
    path.join(__dirname, "..", "src", "branding-init.js"),
    "utf8"
  );

  beforeEach(() => {
    window.localStorage.clear();
    delete window.__puthiflowInitialTheme;
    delete document.documentElement.dataset.theme;
  });

  test("stamps the saved dark preference before paint", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    eval(initCode); // eslint-disable-line no-eval
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.__puthiflowInitialTheme).toBe("dark");
    expect(typeof window.__puthiflowSplashStartedAt).toBe("number");
  });

  test("defaults to light with no saved preference", () => {
    eval(initCode); // eslint-disable-line no-eval
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(window.__puthiflowInitialTheme).toBe("light");
  });
});
