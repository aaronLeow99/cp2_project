// The launch screen plugin (A1.03 app shell): the launch theme points at the word GatherX, the
// resource files it writes are well formed and use the theme's colours, and it stays for one second.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { palettes } from "../../frontend/mobile/src/l0-foundations/tokens.ts";

const require = createRequire(import.meta.url);
const { FILES, holdLaunchScreen, LAUNCH_MS, useGatherxSplash, WORD_WIDTH } = require("../../frontend/mobile/plugins/with-gatherx-launch.js");

test("the launch theme's window background becomes the word, once", () => {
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

test("Android 12 and later draw the word on the splash", () => {
  const v31 = FILES["res/values-v31/gatherx_splash.xml"];
  assert.match(v31, /windowSplashScreenAnimatedIcon">@drawable\/gatherx_splash_icon/);
  assert.match(v31, /windowSplashScreenBackground">@color\/gatherx_splash_bg/);
});

test("the word is black on light and white on dark, and Android 12 does not cut it", () => {
  const { BOTTOM, CAP_HEIGHT, WIDTH } = require("../../frontend/mobile/plugins/gatherx-wordmark.js");
  for (const [folder, scheme] of [["drawable", "light"], ["drawable-night", "dark"]]) {
    const icon = FILES[`res/${folder}/gatherx_splash_icon.xml`].toLowerCase();
    assert.ok(icon.includes(`fillcolor="${palettes[scheme].text}"`), scheme);
  }
  // Android 12 shows the middle circle of 192 dp.
  assert.ok(Math.hypot(WORD_WIDTH / 2, (BOTTOM + CAP_HEIGHT / 2) * (WORD_WIDTH / WIDTH)) < 96);
});

const ACTIVITY = `package com.gatherx.app

import android.os.Build
import android.os.Bundle

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    setTheme(R.style.AppTheme);
    super.onCreate(null)
  }

  override fun invokeDefaultOnBackPressed() {
      super.invokeDefaultOnBackPressed()
  }
}
`;

test("the first frame waits for one second and for the first page, only when the app is opened", () => {
  assert.equal(LAUNCH_MS, 1000);
  const held = holdLaunchScreen(ACTIVITY);
  assert.match(held, /super\.onCreate\(null\)\n {4}if \(savedInstanceState == null\) holdLaunchScreen\(\)\n/);
  assert.match(held, /if \(shown < 1000 \|\| \(shown < 6000 && isEmpty\(content\)\)\) return false\n/);
  for (const name of ["android.os.Process", "android.os.SystemClock", "android.view.View", "android.view.ViewGroup", "android.view.ViewTreeObserver", "com.facebook.react.ReactRootView"])
    assert.ok(held.includes(`import ${name}\n`), name);
  assert.equal((held.match(/{/g) ?? []).length, (held.match(/}/g) ?? []).length);
});

test("the hold is added once, and an activity it does not know is an error", () => {
  const held = holdLaunchScreen(ACTIVITY);
  assert.equal(holdLaunchScreen(held), held);
  assert.throws(() => holdLaunchScreen("package com.gatherx.app\n"), /with-gatherx-launch/);
});
