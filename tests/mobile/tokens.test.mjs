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

/** WCAG contrast of two #rrggbb colours. */
function contrast(a, b) {
  const light = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((at) => {
      const part = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [light(a), light(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

for (const [scheme, colors] of Object.entries(palettes)) {
  test(`${scheme}: text reaches 4.5:1 and control outlines 3:1 on every page colour (ui-spec 3.1)`, () => {
    for (const under of ["bg", "surface", "surfaceMuted"]) {
      for (const text of ["text", "textMuted", "danger", "teal"]) {
        const ratio = contrast(colors[text], colors[under]);
        assert.ok(ratio >= 4.5, `${text} on ${under}: ${ratio.toFixed(2)}`);
      }
      const ratio = contrast(colors.input, colors[under]);
      assert.ok(ratio >= 3, `input on ${under}: ${ratio.toFixed(2)}`);
    }
    for (const fill of ["primary", "danger"]) {
      const ratio = contrast(colors.primaryFg, colors[fill]);
      assert.ok(ratio >= 4.5, `primaryFg on ${fill}: ${ratio.toFixed(2)}`);
    }
  });
}
