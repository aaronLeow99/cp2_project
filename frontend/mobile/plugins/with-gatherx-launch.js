// Expo config plugin: the launch screen (A1.03 app shell, owner requirement 2026-12-22).
//
// The Android system splash (Android 12 and later) shows a black and white GatherX mark centred on
// the app's background colour, in the device's light or dark mode, until the first frame; older
// Android shows the same mark as the window background. The generated android/ folder is
// git-ignored, so everything is written from here.
//
// The mark: a rounded square with an X (the "X" of GatherX), black on light and white on dark. It
// sits inside the central two thirds of the 288 dp icon area, which Android 12 does not crop.
const fs = require("node:fs");
const path = require("node:path");
const { withAndroidStyles, withDangerousMod } = require("expo/config-plugins");

const LIGHT_BG = "#F5F5F5"; // palettes.light.bg
const DARK_BG = "#0A0A0A"; // palettes.dark.bg

function icon(square, cross) {
  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="288dp"
    android:height="288dp"
    android:viewportWidth="288"
    android:viewportHeight="288">
  <path android:fillColor="${square}" android:pathData="M112,80h64a32,32 0 0 1 32,32v64a32,32 0 0 1 -32,32h-64a32,32 0 0 1 -32,-32v-64a32,32 0 0 1 32,-32z" />
  <path
      android:strokeColor="${cross}"
      android:strokeWidth="14"
      android:strokeLineCap="round"
      android:pathData="M118,118L170,170M170,118L118,170" />
</vector>
`;
}

const FILES = {
  "res/drawable/gatherx_splash_icon.xml": icon("#111111", "#FFFFFF"),
  "res/drawable-night/gatherx_splash_icon.xml": icon("#F5F5F5", "#111111"),
  "res/values/gatherx_splash.xml": `<resources>
  <color name="gatherx_splash_bg">${LIGHT_BG}</color>
</resources>
`,
  "res/values-night/gatherx_splash.xml": `<resources>
  <color name="gatherx_splash_bg">${DARK_BG}</color>
</resources>
`,
  // Before Android 12 the window background is the splash: the colour with the mark centred.
  "res/drawable/gatherx_splash.xml": `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
  <item android:drawable="@color/gatherx_splash_bg" />
  <item android:drawable="@drawable/gatherx_splash_icon" android:gravity="center" android:width="144dp" android:height="144dp" />
</layer-list>
`,
  // Android 12 and later: the system splash.
  "res/values-v31/gatherx_splash.xml": `<resources>
  <style name="Theme.App.SplashScreen" parent="AppTheme">
    <item name="android:windowBackground">@drawable/gatherx_splash</item>
    <item name="android:windowSplashScreenBackground">@color/gatherx_splash_bg</item>
    <item name="android:windowSplashScreenAnimatedIcon">@drawable/gatherx_splash_icon</item>
  </style>
</resources>
`,
};

/** Points the launch theme's window background at the mark. Pure, so tests can call it. */
function useGatherxSplash(styles) {
  const style = styles.resources.style?.find((item) => item.$.name === "Theme.App.SplashScreen");
  if (!style) return styles;
  const items = (style.item ?? []).filter((item) => item.$.name !== "android:windowBackground");
  items.push({ $: { name: "android:windowBackground" }, _: "@drawable/gatherx_splash" });
  style.item = items;
  return styles;
}

function withGatherxLaunch(config) {
  config = withAndroidStyles(config, (mod) => {
    mod.modResults = useGatherxSplash(mod.modResults);
    return mod;
  });
  return withDangerousMod(config, [
    "android",
    (mod) => {
      const main = path.join(mod.modRequest.platformProjectRoot, "app", "src", "main");
      for (const [file, contents] of Object.entries(FILES)) {
        const target = path.join(main, file);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, contents);
      }
      return mod;
    },
  ]);
}

module.exports = withGatherxLaunch;
module.exports.useGatherxSplash = useGatherxSplash;
module.exports.FILES = FILES;
