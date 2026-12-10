

/**
 * Windows Explorer right-click integration.
 *
 * Everything is written under HKEY_CURRENT_USER, so no administrator rights and
 * no elevation prompt are needed. Verbs are registered through
 * `SystemFileAssociations` so they are added to every file of that type without
 * taking over the user's default program for the extension.
 *
 * The module is deliberately split into pure builders (easy to test) and thin
 * `reg.exe` runners. Nothing here parses untrusted input: the only strings that
 * reach the registry come from this file plus `process.execPath`.
 */

const REG_EXE = "reg.exe";

/**
 * Bumped whenever the verb set changes (labels, icons, hidden verbs). At every
 * launch the registered version is compared against this value; a mismatch
 * rewrites the whole integration, so an already-installed copy picks up label
 * or behaviour changes on its next start.
 */
const PLAN_VERSION = "3";

/**
 * `scope` decides where a verb is registered:
 *   - "images":        only formats that can be converted to PDF
 *   - "pdf+images":    the file types the app can open
 *   - "any":           every file (`*`), so a mixed selection can be combined
 *   - "images+pdf+any": all of the above, so the Combine entry sits right next
 *     to Convert on image files (same registry source = adjacent in the menu)
 *     and still appears for PDFs and mixed selections.
 *
 * `extended: true` hides a verb from the normal menu; it appears only when the
 * user right-clicks with Shift held (Windows "extended verbs").
 */
const SHELL_VERBS = [
  {
    id: "PuthiFlow.Convert",
    label: "Convert to PuthiFlow PDF",
    flag: "--convert-images",
    scope: "images",
  },
  {
    id: "PuthiFlow.Combine",
    label: "Combine files in PuthiFlow…",
    flag: "--combine-pdf",
    scope: "images+pdf+any",
  },
  {
    id: "PuthiFlow.Open",
    label: "Open in PuthiFlow",
    flag: "--open",
    scope: "pdf+images",
    extended: true,
  },
];

const REG_SZ = "REG_SZ";

function isSupported() {
  return process.platform === "win32";
}

/** `"C:\path with spaces\PuthiFlow.exe" "--open" "%1"` */
function quote(value) {
  return `"${String(value).replace(/"/g, "")}"`;
}

/**
 * Builds the exact command line Explorer will run for a verb.
 *
 * A development run needs the app directory as the first argument, because
 * `electron.exe` alone does not know which app to start.
 */
function buildCommand({ exePath, appPath, flag, packaged }) {
  const parts = [quote(exePath)];
  if (!packaged && appPath) parts.push(quote(appPath));
  // The selected file must stay quoted: Explorer substitutes %1 in place, and
  // unquoted paths with spaces would split into several arguments.
  parts.push(flag, "\"%1\"");
  return parts.join(" ");
}

function verbRoot(scopeTarget, id) {
  // `*` is the all-files ProgID; extensions go through SystemFileAssociations so
  // the verb is added without changing the user's default program.
  const base =
    scopeTarget === "*"
      ? "HKCU\\Software\\Classes\\*"
      : `HKCU\\Software\\Classes\\SystemFileAssociations\\${scopeTarget}`;
  return `${base}\\shell\\${id}`;
}

/** Every registry key the verb occupies, used for both install and removal. */
function scopeTargets(verb, extensions) {
  const images = extensions.map((ext) => `.${ext}`);
  switch (verb.scope) {
    case "images":
      return images;
    case "any":
      return ["*"];
    case "pdf+images":
      return [".pdf", ...images];
    case "images+pdf+any":
      return [...images, ".pdf", "*"];
    default:
      throw new Error(`Unknown verb scope: ${verb.scope}`);
  }
}

/**
 * Returns a flat plan of registry operations. Pure: no I/O, no globals.
 *
 * @param {{exePath: string, appPath?: string, packaged?: boolean,
 *          extensions: string[]}} options
 * @returns {Array<{key: string, name: string, data: string}>}
 */
function buildPlan({ exePath, appPath, packaged = false, extensions = [] }) {
  if (typeof exePath !== "string" || exePath.trim() === "") {
    throw new Error("Executable path is required for shell integration.");
  }
  if (!Array.isArray(extensions) || extensions.length === 0) {
    throw new Error("At least one image extension is required.");
  }

  const plan = [];
  for (const verb of SHELL_VERBS) {
    const command = buildCommand({ exePath, appPath, flag: verb.flag, packaged });
    for (const target of scopeTargets(verb, extensions)) {
      const root = verbRoot(target, verb.id);
      plan.push({ key: root, name: "MUIVerb", data: verb.label });
      plan.push({ key: root, name: "Icon", data: `${quote(exePath)},0` });
      // Player = one invocation for the whole selection (up to 100 files),
      // which is what a batch conversion needs.
      plan.push({ key: root, name: "MultiSelectModel", data: "Player" });
      if (verb.extended) {
        // Empty "Extended" value = Shift+right-click only, exactly like the
        // built-in "Print"-style extended verbs.
        plan.push({ key: root, name: "Extended", data: "" });
      }
      plan.push({ key: `${root}\\command`, name: "", data: command });
    }
  }
  // Marker so an installed copy can detect that the verb set changed and
  // rewrite itself (labels, icons, hidden verbs) on the next start.
  plan.push({
    key: "HKCU\\Software\\Classes\\PuthiFlow.Integration",
    name: "Version",
    data: PLAN_VERSION,
  });
  return plan;
}

/** Unique keys in a plan, command subkeys first so parents delete cleanly. */
function planKeys(plan) {
  const keys = [...new Set(plan.map((op) => op.key))];
  return keys.sort((a, b) => b.length - a.length);
}

/** The verb keys themselves (no `\command` subkeys); deleting one removes both. */
function planRoots(plan) {
  return planKeys(plan)
    .filter((key) => !/\\command$/i.test(key))
    .sort();
}

function addArgs(op) {
  const args = ["add", op.key];
  if (op.name === "") {
    args.push("/ve");
  } else {
    args.push("/v", op.name);
  }
  args.push("/t", REG_SZ, "/d", op.data, "/f");
  return args;
}

function runReg(execFileSync, args) {
  return execFileSync(REG_EXE, args, {
    windowsHide: true,
    stdio: "ignore",
    timeout: 15000,
  });
}

/**
 * Applies a plan. `execFileSync` is injected so tests can assert the exact
 * argument list without touching the real registry.
 */
function applyPlan(plan, { execFileSync }) {
  if (typeof execFileSync !== "function") {
    throw new Error("execFileSync is required.");
  }
  for (const op of plan) {
    runReg(execFileSync, addArgs(op));
  }
  return true;
}

/** Removes every key in a plan. Missing keys are not an error. */
function removePlan(plan, { execFileSync }) {
  if (typeof execFileSync !== "function") {
    throw new Error("execFileSync is required.");
  }
  for (const key of planKeys(plan)) {
    try {
      runReg(execFileSync, ["delete", key, "/f"]);
    } catch (_) {
      /* already absent: nothing to clean up */
    }
  }
  return true;
}

/**
 * Reads the integration back from the registry.
 *
 * Two things are checked: the `PuthiFlow.Integration\Version` marker (so a
 * renamed label or a new verb gets repaired on the next launch) and every
 * registered command line (so a moved or reinstalled executable gets repaired
 * too). This reports the true state of the feature, not just "some keys exist".
 */
function planMatches(plan, { execFileSync }) {
  const version = plan.find(
    (op) => op.key.endsWith("\\PuthiFlow.Integration") && op.name === "Version"
  );
  if (!version) return false;

  const checks = [
    { key: version.key, name: version.name, data: version.data, named: true },
    ...plan
      .filter((op) => op.name === "")
      .map((op) => ({ key: op.key, name: op.name, data: op.data, named: false })),
  ];
  if (checks.length < 2) return false;

  return checks.every((op) => {
    try {
      const args = ["query", op.key];
      if (op.named) args.push("/v", op.name);
      else args.push("/ve");
      const output = execFileSync(REG_EXE, args, {
        windowsHide: true,
        encoding: "utf8",
        timeout: 15000,
      });
      return typeof output === "string" && output.includes(op.data);
    } catch (_) {
      return false;
    }
  });
}

module.exports = {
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
};
