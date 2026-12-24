// The release build plugin (A1.08): added once, no secret in it, and never the debug key.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { addReleaseBuild, MARKER, PROPERTIES } = require("../../frontend/mobile/plugins/with-release-build.js");
const gradle = 'android {\n    buildTypes {\n        release {\n            signingConfig signingConfigs.debug\n        }\n    }\n}\n';

test("the block is added once, after the generated release settings it replaces", () => {
  const once = addReleaseBuild(gradle);
  assert.equal(addReleaseBuild(once), once);
  assert.equal(once.split(MARKER).length, 2);
  assert.ok(once.indexOf("signingConfigs.release : null") > once.indexOf("signingConfig signingConfigs.debug"));
});

test("the key's file and passwords are only named, never written", () => {
  const block = addReleaseBuild(gradle).slice(gradle.length);
  for (const [field, name] of Object.entries(PROPERTIES)) {
    assert.ok(block.includes(`${field}: findProperty("${name}")`), field);
  }
});

test("the app's config uses the plugin", () => {
  const { expo } = JSON.parse(readFileSync(new URL("../../frontend/mobile/app.json", import.meta.url), "utf8"));
  assert.ok(expo.plugins.includes("./plugins/with-release-build.js"));
});
