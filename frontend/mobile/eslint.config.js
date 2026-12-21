// ESLint for the Android app (A1.01): Expo's base flat config with its React, React Hooks and
// TypeScript rules. Run with `pnpm --filter mobile lint`.
//
// Layers (A1.03 app shell, owner requirement 2026-12-22). A lower layer never imports a higher one;
// a violation fails lint. `lib/` is shared infrastructure (i18n, errors, queries, preferences): any
// layer may import it, and it imports no layer.
//   L0 l0-foundations   colour, type, space, radius, shadow, motion, icons
//   L1 l1-controls      Button, IconButton, Input, Avatar, Switch
//   L2 l2-compositions  SearchField, Dialog, Popover, Tabs, Toast
//   L3 l3-components    ActivityCard, JoinCTA, PollCard, GearItem
//   L4 l4-features      CreateStudio, ChatRoom, Calendar, Profile (api, hooks, screens' parts)
//   L5 l5-shell + app   AppShell, Drawer, bottom tabs, pages (expo-router's `app/`)
/* global __dirname */
const expoConfig = require("eslint-config-expo/flat");
const { defineConfig } = require("eslint/config");

const layers = ["l0-foundations", "l1-controls", "l2-compositions", "l3-components", "l4-features", "l5-shell"];
const higher = (index) => [...layers.slice(index + 1), "app"];
const zones = [
  ...layers.flatMap((layer, index) =>
    higher(index).map((from) => ({
      target: `./src/${layer}`,
      from: `./src/${from}`,
      message: `${layer} must not import ${from}: a lower layer never imports a higher one (see eslint.config.js).`,
    })),
  ),
  ...[...layers, "app"].map((from) => ({
    target: "./src/lib",
    from: `./src/${from}`,
    message: `lib is shared infrastructure and imports no layer (not ${from}).`,
  })),
];

module.exports = defineConfig([
  expoConfig,
  { ignores: ["android/**", "dist/**", ".expo/**", "screenshots/**"] },
  { files: ["src/**/*.{ts,tsx}"], rules: { "import/no-restricted-paths": ["error", { basePath: __dirname, zones }] } },
]);
