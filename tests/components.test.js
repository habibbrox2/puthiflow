/** @jest-environment jsdom */
/**
 * React component tests.
 *
 * Components are rendered for real with react-dom/client inside jsdom; only
 * pdf.js is mocked (canvas rendering is impossible in jsdom), which the task
 * rules allow for isolated unit tests.
 */
const React = require("react");
const { createRoot } = require("react-dom/client");

// React 18.3 exposes act; older 18.x only ships it via react-dom/test-utils.
const act = React.act || require("react-dom/test-utils").act;

const mockGetDocument = jest.fn();

jest.mock("pdfjs-dist", () => ({
  getDocument: (...args) => mockGetDocument(...args),
}));

const Toolbar = require("../src/components/Toolbar").default;
const PdfViewer = require("../src/components/PdfViewer").default;

global.IS_REACT_ACT_ENVIRONMENT = true;

let container;
let root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  mockGetDocument.mockReset();
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
});

function fakePage() {
  return {
    getViewport: ({ scale }) => ({ width: 600 * scale, height: 800 * scale }),
    render: jest.fn(() => ({ promise: Promise.resolve(), cancel: jest.fn() })),
  };
}

function fakeDocument(numPages = 1) {
  return {
    numPages,
    getPage: jest.fn(async () => fakePage()),
    destroy: jest.fn(),
  };
}

async function changeFile(input, file) {
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => {
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
}

describe("Toolbar", () => {
  test("renders the Open PDF action", async () => {
    await act(async () => {
      root.render(React.createElement(Toolbar));
    });
    expect(container.textContent).toContain("Open PDF");
  });

  test("opens the native dialog and shows the selected path", async () => {
    window.puthiflowApi = {
      openFileDialog: jest.fn(async () => ({
        canceled: false,
        filePaths: ["C:\\docs\\report.pdf"],
      })),
    };

    await act(async () => {
      root.render(React.createElement(Toolbar));
    });

    const button = container.querySelector("button");
    await act(async () => {
      button.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });

    expect(window.puthiflowApi.openFileDialog).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("C:\\docs\\report.pdf");
  });

  test("stays unchanged when the dialog is cancelled", async () => {
    window.puthiflowApi = {
      openFileDialog: jest.fn(async () => ({ canceled: true, filePaths: [] })),
    };

    await act(async () => {
      root.render(React.createElement(Toolbar));
    });
    await act(async () => {
      container
        .querySelector("button")
        .dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });

    expect(container.textContent).not.toContain("Selected:");
  });

  test("survives a failing dialog call", async () => {
    const failing = jest.fn(async () => {
      throw new Error("dialog exploded");
    });
    window.puthiflowApi = { openFileDialog: failing };
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    await act(async () => {
      root.render(React.createElement(Toolbar));
    });
    await act(async () => {
      container
        .querySelector("button")
        .dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });

    expect(failing).toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
  });
});

describe("PdfViewer", () => {
  test("loads a PDF file and renders a page", async () => {
    const doc = fakeDocument(1);
    mockGetDocument.mockReturnValue({ promise: Promise.resolve(doc) });
    const context = {};
    const contextSpy = jest
      .spyOn(window.HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(context);

    await act(async () => {
      root.render(React.createElement(PdfViewer));
    });

    const input = container.querySelector("input[type=\"file\"]");
    const file = { name: "test.pdf", arrayBuffer: async () => new ArrayBuffer(8) };

    await changeFile(input, file);
    // Flush the render effect.
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockGetDocument).toHaveBeenCalledWith({ data: expect.any(ArrayBuffer) });
    expect(doc.getPage).toHaveBeenCalledWith(1);
    expect(container.querySelector("canvas")).not.toBeNull();

    contextSpy.mockRestore();
  });

  test("shows an error for an unreadable PDF without crashing", async () => {
    mockGetDocument.mockImplementation(() => ({
      promise: Promise.reject(new Error("Invalid PDF structure.")),
    }));

    await act(async () => {
      root.render(React.createElement(PdfViewer));
    });
    const input = container.querySelector("input[type=\"file\"]");

    await changeFile(input, {
      name: "broken.pdf",
      arrayBuffer: async () => new ArrayBuffer(4),
    });

    expect(container.querySelector("[role=\"alert\"]").textContent).toMatch(
      /Invalid PDF structure/i
    );
    expect(container.querySelector("canvas")).toBeNull();
  });

  test("rejects non-PDF files before touching pdf.js", async () => {
    await act(async () => {
      root.render(React.createElement(PdfViewer));
    });
    const input = container.querySelector("input[type=\"file\"]");

    await changeFile(input, {
      name: "photo.png",
      arrayBuffer: async () => new ArrayBuffer(4),
    });

    expect(mockGetDocument).not.toHaveBeenCalled();
    expect(container.querySelector("[role=\"alert\"]").textContent).toMatch(/only \.pdf/i);
  });

  test("destroys the document on unmount (resource cleanup)", async () => {
    const doc = fakeDocument(1);
    mockGetDocument.mockReturnValue({ promise: Promise.resolve(doc) });
    jest
      .spyOn(window.HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue({});

    await act(async () => {
      root.render(React.createElement(PdfViewer));
    });
    await changeFile(container.querySelector("input[type=\"file\"]"), {
      name: "cleanup.pdf",
      arrayBuffer: async () => new ArrayBuffer(8),
    });
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      root.unmount();
    });
    // afterEach unmounts again; render a fresh root so the hook cannot throw.
    root = createRoot(container);

    expect(doc.destroy).toHaveBeenCalled();
  });
});
