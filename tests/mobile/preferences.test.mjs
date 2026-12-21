import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseLocale, resolveScheme, themePreference } from "../../frontend/mobile/src/lib/preferences.ts";

test("a saved, supported language wins over the device", () => {
  assert.equal(chooseLocale("ms", ["zh-Hans-MY"]), "ms");
  assert.equal(chooseLocale("zh-CN", ["en-MY"]), "zh-CN");
});

test("without a saved language the device decides, zh variants become zh-CN, else English", () => {
  assert.equal(chooseLocale(null, ["zh-Hant-TW", "en-US"]), "zh-CN");
  assert.equal(chooseLocale(undefined, ["ms-MY"]), "ms");
  assert.equal(chooseLocale(null, ["fr-FR", "de-DE"]), "en");
  assert.equal(chooseLocale(null, []), "en");
});

test("an unknown saved value is ignored", () => {
  assert.equal(chooseLocale("fr", ["ms-MY"]), "ms");
});

test("theme: a fixed choice wins; system follows the device, light when unknown", () => {
  assert.equal(resolveScheme("dark", "light"), "dark");
  assert.equal(resolveScheme("light", "dark"), "light");
  assert.equal(resolveScheme("system", "dark"), "dark");
  assert.equal(resolveScheme("system", null), "light");
  assert.equal(themePreference("dark"), "dark");
  assert.equal(themePreference("sepia"), "system");
  assert.equal(themePreference(null), "system");
});
