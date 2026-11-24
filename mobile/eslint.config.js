// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["dist/*"],
  },
  {
    // Code style in AGENTS.md: at most 2 levels of nested blocks per function. The throwaway spike
    // is exempt (deleted once the pipeline replaces it).
    rules: { "max-depth": ["error", 2] },
    ignores: ["src/spike/**"],
  },
]);
