import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { covers, coverKeys, cssNames, palettes, radius } from "../../frontend/mobile/src/l0-foundations/tokens.ts";

const css = readFileSync(new URL("../../frontend/web/src/styles/tokens.css", import.meta.url), "utf8");

/** The custom properties declared in the first block whose selector list starts with `selector`. */
function block(selector) {
  const start = css.indexOf(`${selector}`);
  assert.notEqual(start, -1, `${selector} block missing in tokens.css`);
  const open = css.indexOf("{", start);
  const body = css.slice(open + 1, css.indexOf("}", open));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

const light = block(":root,");
const dark = block(".dark {");

test("light palette matches the web's :root tokens", () => {
  for (const [key, name] of Object.entries(cssNames)) {
    assert.equal(palettes.light[key], light[name], `${key} (${name})`);
  }
});

test("dark palette matches the web's .dark tokens", () => {
  for (const [key, name] of Object.entries(cssNames)) {
    assert.equal(palettes.dark[key], dark[name] ?? light[name], `${key} (${name})`);
  }
});

test("radii match the web's --radius tokens", () => {
  const css2xl = { sm: "--radius-sm", md: "--radius-md", lg: "--radius-lg", xl: "--radius-xl", xxl: "--radius-2xl" };
  for (const [key, name] of Object.entries(css2xl)) assert.equal(`${radius[key]}px`, light[name], name);
});

test("category cover tints match the web's --cover-* tokens in both themes", () => {
  for (const [scheme, source] of [["light", light], ["dark", dark]]) {
    for (const key of coverKeys) {
      assert.equal(covers[scheme][key].bg, source[`--cover-${key}-bg`], `${scheme} ${key} bg`);
      assert.equal(covers[scheme][key].fg, source[`--cover-${key}-fg`], `${scheme} ${key} fg`);
    }
  }
});
