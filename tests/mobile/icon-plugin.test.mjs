// The launcher icon plugin (A1.10): the whole word stays inside the circle that no launcher cuts, the
// three layers are there, and the template's default pictures go.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { palettes } from "../../frontend/mobile/src/l0-foundations/tokens.ts";

const require = createRequire(import.meta.url);
const { FILES, SPIKED, WORD_WIDTH, writeIcon } = require("../../frontend/mobile/plugins/with-gatherx-icon.js");
const { BOTTOM, CAP_HEIGHT, PATH, TOP, WIDTH } = require("../../frontend/mobile/plugins/gatherx-wordmark.js");

const background = FILES["res/drawable/gatherx_icon_background.xml"];
const word = FILES["res/drawable/gatherx_icon_word.xml"];

/** The farthest corner of the word from the middle of its layer. */
function reach(width) {
  const scale = width / WIDTH;
  return Math.hypot(width / 2, Math.max(-TOP - CAP_HEIGHT / 2, BOTTOM + CAP_HEIGHT / 2) * scale);
}

test("the word's outline is as wide and as high as the numbers it is placed by", () => {
  // Absolute commands only: M, L, H, V and Q.
  assert.match(PATH, /^[MLHVQZ\d .-]+$/);
  const xs = [];
  const ys = [];
  for (const [, command, rest] of PATH.matchAll(/([MLHVQ])([^MLHVQZ]*)/g)) {
    const numbers = rest.match(/-?\d+/g).map(Number);
    if (command === "H") xs.push(...numbers);
    else if (command === "V") ys.push(...numbers);
    else numbers.forEach((value, index) => (index % 2 ? ys : xs).push(value));
  }
  assert.deepEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], [0, WIDTH, TOP, BOTTOM]);
});

test("a round or a square icon never cuts the word", () => {
  // Android promises the middle circle of 66 dp to every shape.
  assert.ok(reach(WORD_WIDTH) < 33, String(reach(WORD_WIDTH)));
  const [, x, y, scale] = word.match(/translateX="([\d.]+)"\s+android:translateY="([\d.]+)"\s+android:scaleX="([\d.]+)"/).map(Number);
  assert.ok(Math.abs(x + (WIDTH * scale) / 2 - 54) < 0.01);
  assert.ok(Math.abs(y - (CAP_HEIGHT * scale) / 2 - 54) < 0.01);
});

test("the two bright stars are inside a round icon", () => {
  for (const { x, y, arm } of SPIKED) assert.ok(Math.hypot(x - 54, y - 54) + arm < 36);
});

test("the icon has a background, the word and a monochrome layer, for both names", () => {
  for (const name of ["ic_launcher", "ic_launcher_round"]) {
    const icon = FILES[`res/mipmap-anydpi-v26/${name}.xml`];
    assert.match(icon, /<background android:drawable="@drawable\/gatherx_icon_background" \/>/);
    assert.match(icon, /<foreground android:drawable="@drawable\/gatherx_icon_word" \/>/);
    assert.match(icon, /<monochrome android:drawable="@drawable\/gatherx_icon_word" \/>/);
  }
});

test("the colours are the light theme's background and text", () => {
  assert.ok(background.toLowerCase().includes(`fillcolor="${palettes.light.bg}" android:pathdata="m0,0h108`));
  assert.ok(word.toLowerCase().includes(`fillcolor="${palettes.light.text}"`));
});

test("every opened tag is closed", () => {
  for (const [file, contents] of Object.entries(FILES)) {
    const open = [];
    for (const [, close, name, self] of contents.matchAll(/<(\/?)([a-z][\w:-]*)[^>]*?(\/?)>/g)) {
      if (close) assert.equal(open.pop(), name, file);
      else if (!self) open.push(name);
    }
    assert.deepEqual(open, [], file);
  }
});

test("the template's pictures are replaced, also when it runs again", () => {
  const main = mkdtempSync(path.join(tmpdir(), "gatherx-icon-"));
  try {
    for (const density of ["hdpi", "xxxhdpi"]) {
      mkdirSync(path.join(main, "res", `mipmap-${density}`), { recursive: true });
      for (const name of ["ic_launcher", "ic_launcher_round"]) writeFileSync(path.join(main, "res", `mipmap-${density}`, `${name}.webp`), "default");
    }
    writeIcon(main);
    writeIcon(main);
    assert.deepEqual(readdirSync(path.join(main, "res", "mipmap-hdpi")), []);
    assert.deepEqual(readdirSync(path.join(main, "res", "mipmap-xxxhdpi")).sort(), ["ic_launcher.png", "ic_launcher_round.png"]);
    assert.equal(readFileSync(path.join(main, "res", "mipmap-anydpi-v26", "ic_launcher.xml"), "utf8"), FILES["res/mipmap-anydpi-v26/ic_launcher.xml"]);
  } finally {
    rmSync(main, { recursive: true, force: true });
  }
});
