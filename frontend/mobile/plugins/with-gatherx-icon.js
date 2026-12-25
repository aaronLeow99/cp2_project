// Expo config plugin: the launcher icon (A1.10, owner requirement 2026-12-25).
//
// An adaptive icon (Android 8 and later): the word "GatherX" in black over a star field, black stars
// on the light background, as the sky of Home in light theme (ui-spec 3.10). The launcher cuts it to
// its own shape; the whole word is inside the 66 dp circle that no shape cuts. Android 13 and later
// can also show the word alone in the colours of the wallpaper (the monochrome layer). Android 7 has
// no adaptive icons and gets the two pictures in assets/icon/.
//
// Expo's own `android.adaptiveIcon` takes pictures only; these layers stay vectors. The generated
// android/ folder is git-ignored, so everything is written from here.
const fs = require("node:fs");
const path = require("node:path");
const { withDangerousMod } = require("expo/config-plugins");

const { wordmark } = require("./gatherx-wordmark");

const BG = "#F4F4F2"; // palettes.light.bg
const INK = "#0B0B0C"; // palettes.light.text

/** The layer's size in dp, of which a launcher shows at most the middle 72. */
const SIZE = 108;
const MIDDLE = SIZE / 2;
/** Its corners are 30.6 dp from the middle; the safe circle has a radius of 33. */
const WORD_WIDTH = 60;

/** The Milky Way: a band through the middle that rises to the right. */
const SLOPE = Math.tan(-0.62);
const HALF_BAND = 17;
const bandY = (x) => MIDDLE + SLOPE * (x - MIDDLE);

/** Star sizes from faint to bright. */
const MAGNITUDES = [
  { radius: 0.28, alpha: 0.45 },
  { radius: 0.38, alpha: 0.65 },
  { radius: 0.52, alpha: 0.85 },
  { radius: 0.75, alpha: 1 },
];
/** The two brightest stars have thin crosses; both are inside every launcher's shape. */
const SPIKED = [
  { x: 71, y: 32, arm: 6.5 },
  { x: 38, y: 77, arm: 4.5 },
];

/** Numbers from 0 to 1 that are the same in every build (mulberry32). */
function random(state) {
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const at = (value) => value.toFixed(2);
const circle = (x, y, r) => `M${at(x - r)},${at(y)}a${r},${r} 0 1,0 ${at(2 * r)},0a${r},${r} 0 1,0 ${at(-2 * r)},0z`;
const cross = ({ x, y, arm }) =>
  `M${x - arm},${y}L${x},${y - 0.28}L${x + arm},${y}L${x},${y + 0.28}zM${x},${y - arm}L${x + 0.28},${y}L${x},${y + arm}L${x - 0.28},${y}z`;

/** Most stars are faint, and they are denser along the band. */
function stars() {
  const next = random(20261225);
  const layers = MAGNITUDES.map(() => "");
  for (let placed = 0; placed < 330; ) {
    const x = next() * SIZE;
    const y = next() * SIZE;
    const away = (y - bandY(x)) / HALF_BAND;
    if (next() > 0.16 + 0.84 * Math.exp(-(away ** 2))) continue;
    const bright = next();
    const size = bright < 0.62 ? 0 : bright < 0.86 ? 1 : bright < 0.97 ? 2 : 3;
    layers[size] += circle(x, y, MAGNITUDES[size].radius);
    placed++;
  }
  layers[3] += SPIKED.map(({ x, y }) => circle(x, y, 0.95)).join("");
  return layers;
}

const round = (color, middle, edge, solid = 0) => `<aapt:attr name="android:fillColor">
        <gradient android:type="radial" android:centerX="0" android:centerY="0" android:gradientRadius="10">
          <item android:offset="0" android:color="#${middle}${color}" />
          <item android:offset="${solid}" android:color="#${middle}${color}" />
          <item android:offset="1" android:color="#${edge}${color}" />
        </gradient>
      </aapt:attr>`;
/** A soft oval: a circle of 10 with a radial colour, stretched to its place. */
const oval = (x, y, width, height, fill, turn = 0) => `  <group android:translateX="${at(x)}" android:translateY="${at(y)}" android:rotation="${turn}" android:scaleX="${at(width / 10)}" android:scaleY="${at(height / 10)}">
    <path android:pathData="${circle(0, 0, 10)}">
      ${fill}
    </path>
  </group>`;

/** The faint light of the band, in patches of unequal size. */
function haze() {
  const next = random(7);
  return Array.from({ length: 14 }, (_, index) => {
    const x = index * 8.5 + next() * 8 - 4;
    return oval(x, bandY(x) + (next() - 0.5) * 12, 16 + next() * 12, 10 + next() * 7, round("0B0B0C", "0F", "00"), -35);
  }).join("\n");
}

const vector = (body) => `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:aapt="http://schemas.android.com/aapt"
    android:width="${SIZE}dp"
    android:height="${SIZE}dp"
    android:viewportWidth="${SIZE}"
    android:viewportHeight="${SIZE}">
${body}
</vector>
`;

const word = wordmark({ color: INK, width: WORD_WIDTH, x: MIDDLE, y: MIDDLE });
const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@drawable/gatherx_icon_background" />
  <foreground android:drawable="@drawable/gatherx_icon_word" />
  <monochrome android:drawable="@drawable/gatherx_icon_word" />
</adaptive-icon>
`;

const FILES = {
  "res/drawable/gatherx_icon_background.xml": vector(
    [
      `  <path android:fillColor="${BG}" android:pathData="M0,0h${SIZE}v${SIZE}h-${SIZE}z" />`,
      haze(),
      ...stars().map((path, index) => `  <path android:fillColor="${INK}" android:fillAlpha="${MAGNITUDES[index].alpha}" android:pathData="${path}" />`),
      `  <path android:fillColor="${INK}" android:fillAlpha="0.85" android:pathData="${SPIKED.map(cross).join("")}" />`,
      // No star behind the word: the field fades out to the plain background there.
      oval(MIDDLE, MIDDLE, 46, 17, round("F4F4F2", "FF", "00", 0.5)),
    ].join("\n"),
  ),
  "res/drawable/gatherx_icon_word.xml": vector(word),
  "res/mipmap-anydpi-v26/ic_launcher.xml": adaptive,
  "res/mipmap-anydpi-v26/ic_launcher_round.xml": adaptive,
};

/** The same drawing as a picture, for Android 7: square, and cut to a circle. */
const PICTURES = ["ic_launcher.png", "ic_launcher_round.png"];

/** Writes the icon into `main` (android/app/src/main) and removes the template's default pictures. */
function writeIcon(main) {
  const res = path.join(main, "res");
  for (const folder of fs.readdirSync(res).filter((name) => name.startsWith("mipmap-"))) {
    for (const file of fs.readdirSync(path.join(res, folder)).filter((name) => /^ic_launcher.*\.(webp|png)$/.test(name))) {
      fs.rmSync(path.join(res, folder, file));
    }
  }
  for (const [file, contents] of Object.entries(FILES)) {
    const target = path.join(main, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, contents);
  }
  const folder = path.join(res, "mipmap-xxxhdpi");
  fs.mkdirSync(folder, { recursive: true });
  for (const name of PICTURES) fs.copyFileSync(require.resolve(`../assets/icon/${name}`), path.join(folder, name));
}

function withGatherxIcon(config) {
  return withDangerousMod(config, [
    "android",
    (mod) => {
      writeIcon(path.join(mod.modRequest.platformProjectRoot, "app", "src", "main"));
      return mod;
    },
  ]);
}

module.exports = withGatherxIcon;
module.exports.FILES = FILES;
module.exports.SPIKED = SPIKED;
module.exports.WORD_WIDTH = WORD_WIDTH;
module.exports.writeIcon = writeIcon;
