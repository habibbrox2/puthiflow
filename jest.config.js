/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: "jsdom",
  roots: ["<rootDir>/tests"],
  moduleNameMapper: {
    "^src/(.*)$": "<rootDir>/src/$1",
    "^assets/(.*)$": "<rootDir>/assets/$1",
    "^\\.\\/(test\\.pdf)$": "<rootDir>/test.pdf",
  },
  transform: {
    "^.+\\.js$": "<rootDir>/node_modules/babel-jest",
  },
  setupFilesAfterEnv: ["<rootDir>/jest.setup.js"],
  testMatch: [
    "<rootDir>/tests/**/*.test.[jt]s?(x)",
    "<rootDir>/**/?(*.|(spec)).[jt]s?(x)",
  ],
};