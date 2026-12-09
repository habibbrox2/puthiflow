/** @type {import('jest').Config} */
module.exports = {
  // jsdom is the default because most suites touch DOM; node-only suites opt
  // out per-file with `@jest-environment node`.
  testEnvironment: "jsdom",
  roots: ["<rootDir>/tests"],
  moduleNameMapper: {
    // Style/asset imports resolve to inert stubs in tests.
    "\\.(css|less|scss|sass)$": "<rootDir>/tests/mocks/styleMock.cjs",
    "\\.(png|jpe?g|gif|svg|ico|woff2?|ttf|eot)$": "<rootDir>/tests/mocks/fileMock.cjs",
    "^src/(.*)$": "<rootDir>/src/$1",
    "^assets/(.*)$": "<rootDir>/assets/$1",
  },
  transform: {
    "^.+\\.(js|jsx|mjs|cjs)$": ["babel-jest", { rootMode: "upward" }],
  },
  // @babel/preset-env transpiles our sources; node_modules stays untouched.
  transformIgnorePatterns: ["/node_modules/"],
  setupFilesAfterEnv: ["<rootDir>/jest.setup.js"],
  testMatch: ["<rootDir>/tests/**/*.test.js"],
  testPathIgnorePatterns: ["/node_modules/", "/dist/", "/installer/"],
  restoreMocks: true,
  testTimeout: 20000,
};
