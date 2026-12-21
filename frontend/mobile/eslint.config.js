// ESLint for the Android app (A1.01): Expo's base flat config with its React, React Hooks and
// TypeScript rules. Run with `pnpm --filter mobile lint`.
const expoConfig = require("eslint-config-expo/flat");
const { defineConfig } = require("eslint/config");

module.exports = defineConfig([
  expoConfig,
  { ignores: ["android/**", "dist/**", ".expo/**", "screenshots/**"] },
]);
