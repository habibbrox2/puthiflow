/**
 * @jest-environment node
 *
 * IPC security rules: sender validation, navigation policy and the path
 * authorizer. Pure functions, no Electron.
 */

const path = require("path");
const { pathToFileURL } = require("url");

const {
  createPathAuthorizer,
  entryUrl,
  fileUrlToPath,
  isAllowedNavigation,
  isTrustedSender,
  pathKey,
  samePath,
} = require("../src/ipc-security");

const ENTRY = path.join(__dirname, "..", "src", "index.html");
const ENTRY_URL = pathToFileURL(ENTRY).href;

describe("fileUrlToPath", () => {
  test("resolves file urls and rejects every other scheme", () => {
    expect(fileUrlToPath(ENTRY_URL)).toBe(path.resolve(ENTRY));
    expect(fileUrlToPath("https://example.com/x.html")).toBeNull();
    expect(fileUrlToPath("javascript:alert(1)")).toBeNull();
    expect(fileUrlToPath("data:text/html,<script>")).toBeNull();
    expect(fileUrlToPath("blob:file:///x")).toBeNull();
    expect(fileUrlToPath(42)).toBeNull();
  });
});

describe("isTrustedSender", () => {
  test("accepts only the entry document", () => {
    expect(isTrustedSender({ senderFrame: { url: ENTRY_URL } }, ENTRY)).toBe(true);
    expect(
      isTrustedSender({ senderFrame: { url: `${ENTRY_URL}#page=3` } }, ENTRY)
    ).toBe(true);
    expect(
      isTrustedSender(
        { senderFrame: { url: "file:///C:/Windows/System32/calc.exe" } },
        ENTRY
      )
    ).toBe(false);
    expect(
      isTrustedSender({ senderFrame: { url: "https://evil.example/" } }, ENTRY)
    ).toBe(false);
  });

  test("fails closed without a frame", () => {
    expect(isTrustedSender({}, ENTRY)).toBe(false);
    expect(isTrustedSender({ senderFrame: {} }, ENTRY)).toBe(false);
    expect(isTrustedSender(null, ENTRY)).toBe(false);
    expect(isTrustedSender(undefined, ENTRY)).toBe(false);
  });

  test("does not accept a path that merely shares the prefix", () => {
    const sibling = path.join(path.dirname(ENTRY), "index.html.evil");
    expect(
      isTrustedSender({ senderFrame: { url: pathToFileURL(sibling).href } }, ENTRY)
    ).toBe(false);
  });
});

describe("isAllowedNavigation", () => {
  test("allows only the entry document", () => {
    expect(isAllowedNavigation(ENTRY_URL, ENTRY)).toBe(true);
    expect(isAllowedNavigation(`${ENTRY_URL}?x=1`, ENTRY)).toBe(true);
    expect(isAllowedNavigation("file:///C:/Users/public/evil.html", ENTRY)).toBe(false);
    expect(isAllowedNavigation("https://evil.example/", ENTRY)).toBe(false);
    expect(isAllowedNavigation("blob:file:///x", ENTRY)).toBe(false);
  });
});

describe("createPathAuthorizer", () => {
  test("authorizes exact paths only", () => {
    const auth = createPathAuthorizer();
    auth.allow("C:\\Users\\me\\doc.pdf");

    expect(auth.isAllowed("C:\\Users\\me\\doc.pdf")).toBe(true);
    // Windows paths are case-insensitive; other platforms are not.
    expect(auth.isAllowed("c:\\users\\me\\DOC.pdf")).toBe(process.platform === "win32");
    expect(auth.isAllowed("C:\\Users\\me\\other.pdf")).toBe(false);
    expect(auth.isAllowed("C:\\Users\\me")).toBe(false);
    expect(auth.isAllowed("C:\\Users\\me\\doc.pdf\\..\\other.pdf")).toBe(false);
  });

  test("ignores empty values and can be cleared", () => {
    const auth = createPathAuthorizer();
    auth.allow("");
    auth.allow("   ");
    auth.allow(null);
    auth.allow(42);
    expect(auth.size).toBe(0);

    auth.allow("C:\\x.pdf");
    expect(auth.size).toBe(1);
    auth.clear();
    expect(auth.isAllowed("C:\\x.pdf")).toBe(false);
  });

  test("resolves relative paths before comparing", () => {
    const auth = createPathAuthorizer();
    auth.allow(path.join(process.cwd(), "sub", "..", "file.pdf"));
    expect(auth.isAllowed(path.join(process.cwd(), "file.pdf"))).toBe(true);
  });
});

describe("path helpers", () => {
  test("samePath compares normalized paths", () => {
    expect(samePath("C:\\a\\b", "C:\\a\\b")).toBe(true);
    expect(samePath("C:\\a\\b", "c:\\A\\B")).toBe(process.platform === "win32");
    expect(samePath("C:\\a\\b", "C:\\a\\c")).toBe(false);
  });

  test("pathKey is stable", () => {
    expect(pathKey("C:\\a\\b")).toBe(pathKey("C:\\a\\b"));
  });

  test("entryUrl is a file url of the entry document", () => {
    const url = entryUrl(ENTRY);
    expect(url).toMatch(/^file:/);
    expect(fileUrlToPath(url)).toBe(path.resolve(ENTRY));
  });
});
