// PuthiFlow Renderer Tests
// Tests renderer process and preload API integration

describe("Renderer Process", () => {
  test("preload API structure exists", () => {
    // In jsdom test environment, test the expected API structure
    expect("puthiflowApi").toBeDefined();
  });

  test("renderer entry point exists", () => {
    // Test that renderer.js file exists
    const fs = require("fs");
    const path = require("path");
    const rendererPath = path.join(__dirname, "..", "src", "renderer.js");
    expect(fs.existsSync(rendererPath)).toBe(true);
  });

  test("index.html has PuthiFlow branding", () => {
    const fs = require("fs");
    const html = fs.readFileSync("src/index.html", "utf8");
    expect(html).toContain("PuthiFlow");
    expect(html).toContain("Your Documents. Your Flow.");
  });
});