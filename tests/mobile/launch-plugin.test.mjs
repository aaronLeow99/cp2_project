// The launch screen plugin (A1.03 app shell): the launch theme points at the GatherX mark, and the
// resource files it writes are well formed and use the theme's background colours.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { palettes } from "../../frontend/mobile/src/l0-foundations/tokens.ts";

const require = createRequire(import.meta.url);
const { FILES, useGatherxSplash } = require("../../frontend/mobile/plugins/with-gatherx-launch.js");

test("the launch theme's window background becomes the mark, once", () => {
  const styles = {
    resources: {
      style: [
        {
          $: { name: "Theme.App.SplashScreen", parent: "AppTheme" },
          item: [{ $: { name: "android:windowBackground" }, _: "@drawable/splashscreen_logo" }],
        },
      ],
    },
  };
  useGatherxSplash(styles);
  useGatherxSplash(styles);
  const items = styles.resources.style[0].item;
  assert.equal(items.length, 1);
  assert.equal(items[0]._, "@drawable/gatherx_splash");
});

test("a style file without the launch theme is left alone", () => {
  const styles = { resources: { style: [{ $: { name: "AppTheme" } }] } };
  assert.deepEqual(useGatherxSplash(structuredClone(styles)), styles);
});

test("every resource file is XML with one root and matching tags", () => {
  for (const [file, contents] of Object.entries(FILES)) {
    assert.ok(contents.startsWith("<?xml") || contents.startsWith("<resources>"), file);
    const opens = (contents.match(/<(vector|layer-list|resources|style)\b/g) ?? []).length;
    const closes = (contents.match(/<\/(vector|layer-list|resources|style)>/g) ?? []).length;
    const selfClosed = (contents.match(/<vector\b[^>]*\/>/g) ?? []).length;
    assert.equal(opens - selfClosed, closes, file);
  }
});

test("the splash colours are the light and dark backgrounds of the theme", () => {
  assert.ok(FILES["res/values/gatherx_splash.xml"].toLowerCase().includes(`>${palettes.light.bg}<`));
  assert.ok(FILES["res/values-night/gatherx_splash.xml"].toLowerCase().includes(`>${palettes.dark.bg}<`));
});

test("Android 12 and later draw the mark on the splash", () => {
  const v31 = FILES["res/values-v31/gatherx_splash.xml"];
  assert.match(v31, /windowSplashScreenAnimatedIcon">@drawable\/gatherx_splash_icon/);
  assert.match(v31, /windowSplashScreenBackground">@color\/gatherx_splash_bg/);
});
