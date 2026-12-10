// Guards for the design tokens: WCAG contrast of every token pair in light and dark, and no raw
// hex colours in CSS outside src/styles/tokens.css.
import { describe, expect, it } from "vitest";
import tokensCss from "./tokens.css?raw";

const cssFiles = import.meta.glob<string>("../**/*.css", {
  query: "?raw",
  import: "default",
  eager: true,
});

/**
 * CSS files still allowed raw colours, each with the task that removes the exemption.
 * Adding an entry needs the owner's approval.
 */
// Files allowed raw hex colours, with the task that removes them. Empty since T-W1.08.
const HEX_EXEMPT: Record<string, string> = {};

const HEX = /#[0-9a-fA-F]{3,8}\b/g;
const COVERS = ["orange", "green", "violet", "teal", "slate", "rose", "blue", "amber"];

/**
 * Colour custom properties of the first rule whose selector matches (CRLF-safe): hex values as
 * they are, translucent `rgb(r g b / a)` values composited over that rule's --bg.
 */
function block(selector: RegExp, base: Record<string, string> = {}): Record<string, string> {
  const start = tokensCss.search(selector);
  expect(start, `${selector} block in tokens.css`).toBeGreaterThanOrEqual(0);
  const body = tokensCss.slice(start, tokensCss.indexOf("}", start));
  const values: Record<string, string> = { ...base };
  for (const [, name, value] of body.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6});/g)) {
    values[name] = value;
  }
  for (const [, name, r, g, b, a] of body.matchAll(
    /--([\w-]+):\s*rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\);/g,
  )) {
    values[name] = over([Number(r), Number(g), Number(b)], Number(a), values.bg);
  }
  return values;
}

/** The opaque colour of `rgb` at `alpha` over the hex `background`. */
function over(rgb: number[], alpha: number, background: string): string {
  return `#${rgb
    .map((channel, i) => {
      const under = parseInt(background.slice(1 + i * 2, 3 + i * 2), 16);
      return Math.round(channel * alpha + under * (1 - alpha))
        .toString(16)
        .padStart(2, "0");
    })
    .join("")}`;
}

const light = block(/:root,\s*\.light\s*\{/);
const themes = { light, dark: block(/\n\.dark\s*\{/, light) };

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

/** [foreground, background, minimum ratio]: text 4.5:1, input borders 3:1 (WCAG 1.4.11). */
const PAIRS: [string, string, number][] = [
  ...["bg", "surface", "surface-muted"].flatMap((background): [string, string, number][] => [
    ...["text", "text-muted", "primary", "success", "warning", "danger"].map(
      (fg): [string, string, number] => [fg, background, 4.5],
    ),
    ["input", background, 3],
  ]),
  ["primary-fg", "primary", 4.5],
  ["primary-fg", "primary-hover", 4.5],
  ["primary-fg", "danger", 4.5],
  ["primary-fg", "danger-hover", 4.5],
  ["primary", "primary-soft", 4.5],
  ["text", "primary-soft", 4.5],
  // Glass over the page background, its denser variant and the solid fallback. Text on glass is
  // text or text-muted, never primary (web_architecture section 8).
  ...["glass-bg", "glass-bg-strong", "glass-solid"].flatMap((glass): [string, string, number][] => [
    ["text", glass, 4.5],
    ["text-muted", glass, 4.5],
    ["input", glass, 3],
    // Destructive menu rows (Sign out is not one, but the variant exists).
    ["danger", glass, 4.5],
  ]),
  ["brand-panel-fg", "brand-panel", 4.5],
  ["brand-panel-muted", "brand-panel", 4.5],
  ["qr-fg", "qr-bg", 7],
  ...COVERS.map((key): [string, string, number] => [`cover-${key}-fg`, `cover-${key}-bg`, 4.5]),
];

describe("design tokens", () => {
  it.each(Object.entries(themes))("defines every colour in %s", (_theme, values) => {
    for (const [fg, bg] of PAIRS) {
      expect(values[fg], fg).toMatch(/^#/);
      expect(values[bg], bg).toMatch(/^#/);
    }
  });

  it.each(
    Object.entries(themes).flatMap(([theme, values]) =>
      PAIRS.map(([fg, bg, minimum]) => ({ theme, fg, bg, minimum, values })),
    ),
  )("$theme: $fg on $bg is at least $minimum:1", ({ fg, bg, minimum, values }) => {
    expect(contrast(values[fg], values[bg])).toBeGreaterThanOrEqual(minimum);
  });
});

describe("raw colours in CSS", () => {
  it("finds the CSS files", () => {
    expect(Object.keys(cssFiles)).toEqual(
      expect.arrayContaining(["./tokens.css", "./globals.css"]),
    );
  });

  it("allows hex colours only in src/styles/tokens.css", () => {
    const offenders = Object.entries(cssFiles)
      .filter(([path]) => path !== "./tokens.css" && !(path in HEX_EXEMPT))
      .flatMap(([path, css]) => (css.match(HEX) ?? []).map((hex) => `${path}: ${hex}`));
    expect(
      offenders,
      "Raw hex colour in CSS. Root cause: colours must come from tokens so light and dark themes stay consistent. Fix: add a token in src/styles/tokens.css and use var(--token) or its Tailwind class.",
    ).toEqual([]);
  });

  it("keeps the exemption list current", () => {
    for (const path of Object.keys(HEX_EXEMPT)) {
      expect(
        cssFiles[path],
        `${path} is exempt but missing; remove it from HEX_EXEMPT`,
      ).toBeDefined();
      expect(cssFiles[path], `${path} has no hex colour left; remove it from HEX_EXEMPT`).toMatch(
        HEX,
      );
    }
  });
});
