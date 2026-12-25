// Expo config plugin: the launch screen (A1.03 app shell, owner requirement 2026-12-22).
//
// The Android system splash (Android 12 and later) shows the word "GatherX" centred on the app's
// background colour, black on light and white on dark in the device's mode; older Android shows the
// same word as the window background. It stays for one second (owner, 2026-12-25), counted from the
// start of the app: the main activity draws nothing before that. The generated android/ folder is
// git-ignored, so everything is written from here.
const fs = require("node:fs");
const path = require("node:path");
const { withAndroidStyles, withDangerousMod, withMainActivity } = require("expo/config-plugins");

const { wordmark } = require("./gatherx-wordmark");

const LIGHT = { bg: "#F4F4F2", text: "#0B0B0C" }; // palettes.light
const DARK = { bg: "#000000", text: "#F5F3EE" }; // palettes.dark

const LAUNCH_MS = 1000;

/** Android 12 draws the icon at 288 dp and cuts it to the circle of 192 dp in its middle. */
const SIZE = 288;
/** Its corners are 86 dp from the middle; that circle has a radius of 96. */
const WORD_WIDTH = 170;

const icon = (color) => `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="${SIZE}dp"
    android:height="${SIZE}dp"
    android:viewportWidth="${SIZE}"
    android:viewportHeight="${SIZE}">
${wordmark({ color, width: WORD_WIDTH, x: SIZE / 2, y: SIZE / 2 })}
</vector>
`;

const FILES = {
  "res/drawable/gatherx_splash_icon.xml": icon(LIGHT.text),
  "res/drawable-night/gatherx_splash_icon.xml": icon(DARK.text),
  "res/values/gatherx_splash.xml": `<resources>
  <color name="gatherx_splash_bg">${LIGHT.bg}</color>
</resources>
`,
  "res/values-night/gatherx_splash.xml": `<resources>
  <color name="gatherx_splash_bg">${DARK.bg}</color>
</resources>
`,
  // Before Android 12 the window background is the splash: the colour with the word centred.
  "res/drawable/gatherx_splash.xml": `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
  <item android:drawable="@color/gatherx_splash_bg" />
  <item android:drawable="@drawable/gatherx_splash_icon" android:gravity="center" android:width="${SIZE}dp" android:height="${SIZE}dp" />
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

/** Points the launch theme's window background at the word. Pure, so tests can call it. */
function useGatherxSplash(styles) {
  const style = styles.resources.style?.find((item) => item.$.name === "Theme.App.SplashScreen");
  if (!style) return styles;
  const items = (style.item ?? []).filter((item) => item.$.name !== "android:windowBackground");
  items.push({ $: { name: "android:windowBackground" }, _: "@drawable/gatherx_splash" });
  style.item = items;
  return styles;
}

const MARKER = "holdLaunchScreen";
const HOLD = `
  /** Keeps the launch screen for one second from the start of the app (plugins/with-gatherx-launch.js). */
  private fun holdLaunchScreen() {
    val now = SystemClock.elapsedRealtime()
    // The process is older when Android kept it from the last visit: then the second starts here.
    val until = (if (started) now else Process.getStartElapsedRealtime()) + ${LAUNCH_MS}
    started = true
    val content = findViewById<View>(android.R.id.content)
    content.viewTreeObserver.addOnPreDrawListener(object : ViewTreeObserver.OnPreDrawListener {
      override fun onPreDraw(): Boolean {
        if (SystemClock.elapsedRealtime() < until) return false
        content.viewTreeObserver.removeOnPreDrawListener(this)
        return true
      }
    })
  }

  private companion object {
    /** Whether this process has opened the app before. */
    var started = false
  }
`;

/**
 * The activity's first frame waits for the second; Android keeps its launch screen until that frame.
 * An activity that Android restores is left alone. Pure, so tests can call it.
 */
function holdLaunchScreen(contents) {
  if (contents.includes(MARKER)) return contents;
  const imports = ["android.os.Process", "android.os.SystemClock", "android.view.View", "android.view.ViewTreeObserver"];
  const steps = [
    [/^import android\.os\.Bundle$/m, (line) => [line, ...imports.map((name) => `import ${name}`)].join("\n")],
    [/^( *)super\.onCreate\(.*\)$/m, (line, indent) => `${line}\n${indent}if (savedInstanceState == null) ${MARKER}()`],
    [/\n}\s*$/, () => `\n${HOLD}}\n`],
  ];
  return steps.reduce((text, [place, change]) => {
    if (!place.test(text)) throw new Error(`with-gatherx-launch: MainActivity.kt has no place for ${place}`);
    return text.replace(place, change);
  }, contents.replace(/\r\n/g, "\n"));
}

function withGatherxLaunch(config) {
  config = withAndroidStyles(config, (mod) => {
    mod.modResults = useGatherxSplash(mod.modResults);
    return mod;
  });
  config = withMainActivity(config, (mod) => {
    if (mod.modResults.language !== "kt") throw new Error("with-gatherx-launch: expected a Kotlin MainActivity");
    mod.modResults.contents = holdLaunchScreen(mod.modResults.contents);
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
module.exports.LAUNCH_MS = LAUNCH_MS;
module.exports.WORD_WIDTH = WORD_WIDTH;
module.exports.holdLaunchScreen = holdLaunchScreen;
