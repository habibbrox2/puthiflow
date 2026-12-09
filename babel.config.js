/**
 * Babel configuration — used by Jest (babel-jest) only.
 * The shipped renderer is native ES modules loaded directly by Electron and is
 * never transpiled at runtime, so this file must not affect packaging.
 */
module.exports = {
  presets: [
    ["@babel/preset-env", { targets: { node: "current" }, modules: "commonjs" }],
    ["@babel/preset-react", { runtime: "automatic" }],
  ],
};
