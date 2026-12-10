/**
 * @jest-environment node
 *
 * Explorer right-click integration: pure plan builders plus the thin reg.exe
 * runner. No test writes to the real registry — `execFileSync` is injected.
 */

const {
  PLAN_VERSION,
  SHELL_VERBS,
  buildPlan,
  buildCommand,
  applyPlan,
  removePlan,
  planMatches,
  planKeys,
  planRoots,
  isSupported,
  REG_EXE,
} = require("../src/shell-integration");

const EXE = "C:\\Apps\\PuthiFlow\\PuthiFlow.exe";
const APP = "F:\\Development\\Projects\\PdfMaster";
const EXTENSIONS = ["png", "jpg", "webp"];

function plan(options = {}) {
  return buildPlan({ exePath: EXE, extensions: EXTENSIONS, ...options });
}

function opFor(planOps, key, name) {
  return planOps.find(
    (op) => op.key === key && op.name === name
  );
}

function rootsFor(planOps, id) {
  return planRoots(planOps).filter((key) => key.includes(`\\shell\\${id}`));
}

describe("plugin surface", () => {
  test("declares the two visible menu items plus the Shift-only open verb", () => {
    expect(SHELL_VERBS.map((verb) => verb.label)).toEqual([
      "Convert to PuthiFlow PDF",
      "Combine files in PuthiFlow…",
      "Open in PuthiFlow",
    ]);
    expect(new Set(SHELL_VERBS.map((verb) => verb.id)).size).toBe(3);
    expect(SHELL_VERBS.map((verb) => verb.flag)).toEqual([
      "--convert-images",
      "--combine-pdf",
      "--open",
    ]);
    // Only "Open" is hidden behind Shift+right-click.
    expect(SHELL_VERBS.map((verb) => Boolean(verb.extended))).toEqual([
      false,
      false,
      true,
    ]);
  });

  test("reports platform support honestly", () => {
    expect(isSupported()).toBe(process.platform === "win32");
  });
});

describe("command lines", () => {
  test("a packaged build runs the exe directly", () => {
    expect(
      buildCommand({ exePath: EXE, flag: "--open", packaged: true })
    ).toBe(`"${EXE}" --open "%1"`);
  });

  test("a development build passes the app directory first", () => {
    expect(
      buildCommand({ exePath: EXE, appPath: APP, flag: "--combine-pdf", packaged: false })
    ).toBe(`"${EXE}" "${APP}" --combine-pdf "%1"`);
  });

  test("quotes in a path cannot escape the argument", () => {
    const command = buildCommand({
      exePath: "C:\\evil\" & calc.exe",
      flag: "--open",
      packaged: true,
    });
    expect(command).toBe("\"C:\\evil & calc.exe\" --open \"%1\"");
    expect(command.match(/"/g)).toHaveLength(4);
  });
});

describe("buildPlan", () => {
  test("registers Convert on every supported image type", () => {
    const ops = plan();
    for (const extension of EXTENSIONS) {
      expect(
        opFor(
          ops,
          `HKCU\\Software\\Classes\\SystemFileAssociations\\.${extension}\\shell\\PuthiFlow.Convert\\command`,
          ""
        ).data
      ).toBe(`"${EXE}" --convert-images "%1"`);
      expect(opFor(ops, `HKCU\\Software\\Classes\\SystemFileAssociations\\.${extension}\\shell\\PuthiFlow.Convert`, "MUIVerb").data).toBe(
        "Convert to PuthiFlow PDF"
      );
    }
    expect(rootsFor(ops, "PuthiFlow.Convert")).toHaveLength(EXTENSIONS.length);
  });

  test("Combine sits next to Convert on images and also covers PDFs and any file", () => {
    const ops = plan();
    const combineRoots = rootsFor(ops, "PuthiFlow.Combine");
    // images + .pdf + "*"
    expect(combineRoots).toHaveLength(EXTENSIONS.length + 2);
    expect(combineRoots.some((key) => key.endsWith("Classes\\*\\shell\\PuthiFlow.Combine"))).toBe(
      true
    );
    expect(combineRoots.some((key) => key.includes("SystemFileAssociations\\.png\\"))).toBe(true);
    expect(combineRoots.some((key) => key.includes("SystemFileAssociations\\.pdf\\"))).toBe(true);
    expect(opFor(ops, "HKCU\\Software\\Classes\\*\\shell\\PuthiFlow.Combine", "MUIVerb").data).toBe(
      "Combine files in PuthiFlow…"
    );
  });

  test("Open is registered for PDF and images but marked Extended", () => {
    const ops = plan();
    const openRoots = rootsFor(ops, "PuthiFlow.Open");
    expect(openRoots).toHaveLength(EXTENSIONS.length + 1);
    for (const root of openRoots) {
      const extended = opFor(ops, root, "Extended");
      expect(extended).toBeTruthy();
      expect(extended.data).toBe("");
      // Extended verbs keep a normal command so Shift+click still works.
      expect(opFor(ops, `${root}\\command`, "").data).toBe(`"${EXE}" --open "%1"`);
    }
    // The visible pair must never carry the Extended marker.
    for (const id of ["PuthiFlow.Convert", "PuthiFlow.Combine"]) {
      for (const root of rootsFor(ops, id)) {
        expect(opFor(ops, root, "Extended")).toBeUndefined();
      }
    }
  });

  test("every verb advertises the batch-capable selection model and an icon", () => {
    const ops = plan();
    const targets = EXTENSIONS.length + (EXTENSIONS.length + 2) + (EXTENSIONS.length + 1);
    const selection = ops.filter((op) => op.name === "MultiSelectModel");
    expect(selection).toHaveLength(targets);
    expect(selection.every((op) => op.data === "Player")).toBe(true);

    const icons = ops.filter((op) => op.name === "Icon");
    expect(icons).toHaveLength(targets);
    expect(icons.every((op) => op.data === `"${EXE}",0`)).toBe(true);
    expect(ops.filter((op) => op.name === "MUIVerb").every((op) => op.data.length > 0)).toBe(
      true
    );
  });

  test("stamps a version marker so installed copies repair label changes", () => {
    const ops = plan();
    const marker = opFor(ops, "HKCU\\Software\\Classes\\PuthiFlow.Integration", "Version");
    expect(marker).toBeTruthy();
    expect(marker.data).toBe(PLAN_VERSION);
    expect(PLAN_VERSION).toMatch(/^\d+$/);
  });

  test("nothing is written outside HKEY_CURRENT_USER classes", () => {
    for (const op of plan()) {
      expect(op.key.startsWith("HKCU\\Software\\Classes\\")).toBe(true);
      expect(op.key).not.toMatch(/HKLM|HKEY_LOCAL_MACHINE/i);
    }
  });

  test("refuses to build a plan without an executable or extensions", () => {
    expect(() => buildPlan({ exePath: "", extensions: EXTENSIONS })).toThrow(
      /executable path is required/i
    );
    expect(() => buildPlan({ exePath: EXE, extensions: [] })).toThrow(
      /image extension/i
    );
  });
});

describe("applyPlan", () => {
  test("writes values and command keys with reg add", () => {
    const execFileSync = jest.fn();
    const ops = plan({ packaged: true });
    applyPlan(ops, { execFileSync });

    expect(execFileSync).toHaveBeenCalledTimes(ops.length);
    const first = execFileSync.mock.calls[0];
    expect(first[0]).toBe(REG_EXE);
    expect(first[1][0]).toBe("add");
    expect(first[1]).toContain("/f");
    expect(first[2]).toEqual(
      expect.objectContaining({ windowsHide: true, stdio: "ignore" })
    );
  });

  test("uses /ve for the default value of command keys", () => {
    const execFileSync = jest.fn();
    const ops = plan({ packaged: true });
    applyPlan(ops, { execFileSync });

    const commandCall = execFileSync.mock.calls.find(([, args]) =>
      args[1].endsWith("\\command")
    );
    expect(commandCall[1]).toContain("/ve");
    expect(commandCall[1]).toContain("/d");
    expect(commandCall[1].join(" ")).toContain(`"${EXE}" --convert-images "%1"`);
  });

  test("requires an executor", () => {
    expect(() => applyPlan(plan(), {})).toThrow(/execFileSync is required/i);
  });
});

describe("removePlan", () => {
  test("deletes every unique key, command subkeys first", () => {
    const execFileSync = jest.fn();
    const ops = plan({ packaged: true });
    removePlan(ops, { execFileSync });

    const keys = execFileSync.mock.calls.map(([, args]) => args[1]);
    expect(keys).toEqual(planKeys(ops));
    expect(new Set(keys).size).toBe(keys.length);
    expect(execFileSync.mock.calls.every(([, args]) => args[0] === "delete")).toBe(true);
    // A command subkey must be removed before its parent.
    const commandIndex = keys.findIndex((key) => key.endsWith("\\command"));
    const parentKey = keys[commandIndex].replace(/\\command$/, "");
    expect(keys.indexOf(parentKey)).toBeGreaterThan(commandIndex);
  });

  test("missing keys are not an error", () => {
    const execFileSync = jest.fn(() => {
      throw new Error("unable to find the specified registry key");
    });
    expect(() => removePlan(plan(), { execFileSync })).not.toThrow();
  });
});

describe("planMatches", () => {
  /** Fakes `reg query <key> [/ve | /v name]` from a plan's registered values. */
  function registryReader(ops) {
    return jest.fn((command, args) => {
      const key = args[1];
      const named = args.includes("/v");
      const name = named ? args[3] : "";
      const op = ops.find((item) => item.key === key && item.name === name);
      if (!op) throw new Error("unable to find the specified registry key");
      const label = name ? `    ${name}    REG_SZ    ${op.data}` : `    (Default)    REG_SZ    ${op.data}`;
      return `HKEY_CURRENT_USER\n${label}\n`;
    });
  }

  test("accepts a current version and registered commands", () => {
    const ops = plan({ packaged: true });
    const execFileSync = registryReader(ops);
    expect(planMatches(ops, { execFileSync })).toBe(true);
    // one version query + one per command key
    expect(execFileSync.mock.calls.length).toBe(
      1 + ops.filter((op) => op.name === "").length
    );
  });

  test("repairs when the verb set changed (version marker mismatch)", () => {
    const ops = plan({ packaged: true });
    const stale = ops.map((op) =>
      op.name === "Version" ? { ...op, data: String(Number(PLAN_VERSION) - 1) } : op
    );
    const execFileSync = registryReader(stale);
    expect(planMatches(ops, { execFileSync })).toBe(false);
  });

  test("repairs a stale path left behind after the app moved", () => {
    const ops = plan({ packaged: true });
    const execFileSync = jest.fn((command, args) => {
      if (args.includes("Version")) {
        return `HKEY_CURRENT_USER\n    Version    REG_SZ    ${PLAN_VERSION}\n`;
      }
      return "HKEY_CURRENT_USER\n    (Default)    REG_SZ    \"D:\\Old\\PuthiFlow.exe\" --convert-images \"%1\"\n";
    });
    expect(planMatches(ops, { execFileSync })).toBe(false);
  });

  test("rejects missing keys and unreadable output", () => {
    expect(
      planMatches(plan(), {
        execFileSync: jest.fn(() => {
          throw new Error("not found");
        }),
      })
    ).toBe(false);
    expect(planMatches(plan(), { execFileSync: jest.fn(() => undefined) })).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* Uninstall completeness                                              */
/* ------------------------------------------------------------------ */

describe("NSIS uninstall", () => {
  const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "jfif", "webp", "gif", "bmp", "avif"];
  const { readFileSync } = require("fs");
  const { join } = require("path");

  test("removes exactly the keys shell-integration registers", () => {
    const nshPath = join(__dirname, "..", "build", "installer.nsh");
    if (!require("fs").existsSync(nshPath)) {
      // Installer script is not present in this workspace checkout; skip.
      return;
    }
    const nsh = readFileSync(nshPath, "utf8");
    const pattern = /DeleteRegKey HKCU "([^"]*PuthiFlow\.[^"]+)"/g;
    const keys = [];
    let match;
    while ((match = pattern.exec(nsh)) !== null) {
      keys.push(`HKCU\\${match[1]}`);
    }
    // Only the keys owned by shell-integration; the PDF ProgID and the
    // Applications entry are legacy customInstall keys with their own cleanup.
    const ours = keys
      .filter((key) => /PuthiFlow\.(Open|Convert|Combine|Integration)$/.test(key))
      .sort();

    const registered = planRoots(
      buildPlan({ exePath: EXE, extensions: IMAGE_EXTENSIONS, packaged: true })
    );

    expect(ours).toEqual(registered);
  });

  test("app registration uses the same extension list", () => {
    const main = readFileSync(join(__dirname, "..", "src", "main.js"), "utf8");
    const listMatch = /const IMAGE_EXTENSIONS = \[([^\]]+)\]/.exec(main);
    expect(listMatch).toBeTruthy();
    const extensions = [...listMatch[1].matchAll(/"([a-z0-9]+)"/gi)].map((m) => m[1]);
    expect(extensions).toEqual(IMAGE_EXTENSIONS);
  });
});
