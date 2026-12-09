// Jest setup for PuthiFlow tests
// This file runs before each test suite

// Mock pdfjs-dist module globally
jest.mock("pdfjs-dist", () => ({
  getDocument: jest.fn(),
}));

// Mock window object for renderer tests
global.window = global.window || {};
global.puthiflowApi = {
  openFileDialog: async () => ({ canceled: true }),
};