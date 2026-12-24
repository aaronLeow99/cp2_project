import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cssNames, palettes, radius } from "../../frontend/mobile/src/l0-foundations/tokens.ts";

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
  const web = Object.keys(light).filter((name) => name.startsWith("--radius-"));
  assert.deepEqual(Object.keys(radius).map((key) => `--radius-${key}`), web);
  for (const [key, value] of Object.entries(radius)) assert.equal(`${value}px`, light[`--radius-${key}`], key);
});
