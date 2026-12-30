import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const plugin = require("../../frontend/mobile/plugins/with-short-cmake-staging.js");
const { addShortCmakeStaging, MARKER } = plugin;

const settingsGradle = 'rootProject.name = "GatherX"\ninclude ":app"\n';

test("adds the Windows-only staging block once", () => {
  const once = addShortCmakeStaging(settingsGradle);
  assert.ok(once.startsWith(settingsGradle.trimEnd()));
  assert.ok(once.includes('System.getProperty("os.name").toLowerCase().contains("windows")'));
  assert.ok(once.includes('new File(settingsDir, "../../../.cxx")'));
  assert.ok(once.includes("gradle.beforeProject"));
  assert.ok(once.includes("buildStagingDirectory"));
  assert.equal(addShortCmakeStaging(once), once);
  assert.equal(once.split(MARKER).length, 2);
});

test("leaves the config untouched off Windows", () => {
  const config = { name: "GatherX", slug: "gatherx" };
  assert.equal(plugin(config, { platform: "linux" }), config);
  assert.equal(plugin(config, { platform: "darwin" }), config);
});
