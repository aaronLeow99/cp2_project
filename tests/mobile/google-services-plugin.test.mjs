// Google's file for push (A1.21): it is read from outside the repository, its place never gets into the app, and a
// release without it or without the Expo project ID is refused.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const withGoogleServices = require("../../frontend/mobile/plugins/with-google-services.js");
const { addReleaseBuild } = require("../../frontend/mobile/plugins/with-release-build.js");
const { googleServicesFile, VARIABLE } = withGoogleServices;
const { expo } = JSON.parse(readFileSync(new URL("../../frontend/mobile/app.json", import.meta.url), "utf8"));

function home(t, withFile) {
  const folder = mkdtempSync(path.join(tmpdir(), "gatherx-home-"));
  t.after(() => rmSync(folder, { recursive: true }));
  mkdirSync(path.join(folder, "gatherx-secrets"));
  const file = path.join(folder, "gatherx-secrets", "google-services.json");
  if (withFile) writeFileSync(file, "{}");
  return { folder, file };
}

test("the file is found in the user's own folder, or where the variable says", (t) => {
  const { folder, file } = home(t, true);
  assert.equal(googleServicesFile({}, folder), file);
  const other = path.join(folder, "other.json");
  writeFileSync(other, "{}");
  assert.equal(googleServicesFile({ [VARIABLE]: other }, folder), other);
});

test("without the file the project still builds; a wrong path set by hand is an error", (t) => {
  const { folder } = home(t, false);
  assert.equal(googleServicesFile({}, folder), null);
  assert.throws(() => googleServicesFile({ [VARIABLE]: path.join(folder, "gone.json") }, folder), new RegExp(VARIABLE));
});

test("the file's place is not written into the app's config", (t) => {
  const { folder, file } = home(t, true);
  const before = process.env[VARIABLE];
  process.env[VARIABLE] = file;
  t.after(() => (before === undefined ? delete process.env[VARIABLE] : (process.env[VARIABLE] = before)));
  const config = withGoogleServices({ name: "GatherX", slug: "gatherx", android: { package: "com.gatherx.app" } });
  assert.ok(!JSON.stringify(config).includes(path.basename(folder)));
  assert.deepEqual(Object.keys(config.mods.android).sort(), ["appBuildGradle", "dangerous", "projectBuildGradle"]);
});

test("a release says what push is missing", () => {
  const block = addReleaseBuild("");
  assert.match(block, /if \(!file\("google-services\.json"\)\.isFile\(\)/);
  assert.match(block, /google-services\.json is missing/);
  assert.match(block, /the Expo project ID is missing/);
  assert.ok(block.includes(VARIABLE));
});

test("the app has the Expo project, the plugin and its own small icon", () => {
  assert.match(expo.extra.eas.projectId, /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  assert.equal(expo.slug, "gatherx");
  assert.equal(expo.android.package, "com.gatherx.app");
  assert.ok(expo.plugins.includes("./plugins/with-google-services.js"));
  assert.ok(expo.plugins.some((plugin) => Array.isArray(plugin) && plugin[0] === "expo-notifications" && plugin[1].icon));
});
