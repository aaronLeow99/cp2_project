// Guards for the design tokens: WCAG contrast of every token pair in light and dark, also under
// the state layers, the neutral palette (D-14, D-32), and no raw hex colours in CSS outside src/styles/tokens.css.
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

/** Status colours, teal, violet and the level golds: the only tokens with a hue (ui-spec 3.1). */
const HUED = /^(success|warning|danger|danger-hover|teal|violet|on-level|level-[a-z]+)$/;
const GOLDS = ["level-all", "level-beginner", "level-intermediate", "level-advanced"];
const SOLIDS = ["bg", "surface", "surface-muted"];
/** Glass layers, and the state layers drawn on any surface: hover, pressed, selected (4.3). */
const GLASSES = ["glass-bg", "glass-bg-strong", "glass-solid"];
const FILLS = ["glass-fill", "glass-fill-strong", "glass-fill-selected"];
const LAYERED = [...SOLIDS, ...GLASSES].flatMap((base) =>
  FILLS.map((fill) => ({ base, fill, name: `${base}+${fill}` })),
);

/**
 * Colour custom properties of the first rule whose selector matches (CRLF-safe): hex values as
 * they are, translucent `rgb(r g b / a)` values composited over that rule's --bg, and each surface
 * and glass with each state layer on top as `<surface>+<fill>`.
 */
function block(selector: RegExp, base: Record<string, string> = {}): Record<string, string> {
  const start = tokensCss.search(selector);
  expect(start, `${selector} block in tokens.css`).toBeGreaterThanOrEqual(0);
  const body = tokensCss.slice(start, tokensCss.indexOf("}", start));
  const values: Record<string, string> = { ...base };
  for (const [, name, value] of body.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6});/g)) {
    values[name] = value;
  }
  const translucent = [
    ...body.matchAll(/--([\w-]+):\s*rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\);/g),
  ].map(([, name, r, g, b, a]) => ({ name, rgb: [r, g, b].map(Number), alpha: Number(a) }));
  for (const { name, rgb, alpha } of translucent) {
    values[name] = over(rgb, alpha, values.bg);
  }
  // The card's info area behind a speck of star dust: the level gold at 6% (ui-spec 3.1).
  for (const gold of GOLDS.filter((name) => values[name])) {
    const rgb = [1, 3, 5].map((i) => parseInt(values[gold].slice(i, i + 2), 16));
    values[`surface+${gold}-dust`] = over(rgb, 0.06, values.surface);
  }
  // The aurora's lights, each a share of the theme's own teal or violet (ui-spec 3.7).
  const lights = [
    ...body.matchAll(
      /--(aurora-[\w-]+):\s*color-mix\(in srgb, var\(--(\w+)\) (\d+)%, transparent\);/g,
    ),
  ].map(([, name, hue, share]) => ({
    name,
    rgb: [1, 3, 5].map((i) => parseInt(values[hue].slice(i, i + 2), 16)),
    alpha: Number(share) / 100,
  }));
  // On the page, around a card or a button.
  for (const { name, rgb, alpha } of lights) values[name] = over(rgb, alpha, values.bg);
  for (const fill of translucent.filter(({ name }) => FILLS.includes(name))) {
    for (const base of [...SOLIDS, ...GLASSES]) {
      values[`${base}+${fill.name}`] = over(fill.rgb, fill.alpha, values[base]);
      for (const { name, rgb, alpha } of lights.filter((light) => light.name.includes("-side-"))) {
        values[`${base}+${fill.name}+${name}`] = over(rgb, alpha, values[`${base}+${fill.name}`]);
      }
    }
  }
  return values;
}

const sources = import.meta.glob<string>("../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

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

/**
 * [foreground, background, minimum ratio]: text 4.5:1, control outlines and the focus ring 3:1
 * (WCAG 1.4.11), decorative edges 1.3:1. Two pairs fall short under a state layer, so components
 * do not use them there (owner, 2026-12-24): `text-muted` on a selected `surface-muted` (4.40:1 in
 * light) and the `input` outline under any state layer (from 2.55:1). Both change to `text`.
 */
const PAIRS: [string, string, number][] = [
  ...SOLIDS.flatMap((background): [string, string, number][] => [
    ...["text", "text-muted", "primary", "success", "warning", "danger", "teal"].map(
      (fg): [string, string, number] => [fg, background, 4.5],
    ),
    ["input", background, 3],
    ["border", background, 1.3],
  ]),
  ["primary-fg", "primary", 4.5],
  ["primary-fg", "primary-hover", 4.5],
  ["primary-fg", "danger", 4.5],
  ["primary-fg", "danger-hover", 4.5],
  ["primary", "primary-soft", 4.5],
  ["text", "primary-soft", 4.5],
  ["text-muted", "primary-soft", 4.5],
  // Glass over the page background, its denser variant and the solid fallback.
  ...GLASSES.flatMap((glass): [string, string, number][] => [
    ["text", glass, 4.5],
    ["text-muted", glass, 4.5],
    ["input", glass, 3],
    // Destructive menu rows (Sign out is not one, but the variant exists).
    ["danger", glass, 4.5],
    ["teal", glass, 3],
  ]),
  // Under a state layer: text and changed outlines use `text`, the focus ring stays teal.
  ...LAYERED.flatMap(({ base, fill, name }): [string, string, number][] => [
    ["text", name, 4.5],
    ["teal", name, 3],
    ...(base === "surface-muted" && fill === "glass-fill-selected"
      ? []
      : [["text-muted", name, 4.5] as [string, string, number]]),
  ]),
  // Unread counts in the chat list: the filled badge and the outline of a muted chat's badge, on a
  // plain, hovered and selected row.
  ...["surface", "surface-muted", "surface+glass-fill-selected"].map(
    (row): [string, string, number] => ["primary", row, 4.5],
  ),
  ["text-muted", "surface+glass-fill-selected", 3],
  ["brand-panel-fg", "brand-panel", 4.5],
  ["brand-panel-muted", "brand-panel", 4.5],
  // The dark brand panel on the dark page. Not text, so 1.3:1 keeps the edge visible.
  ["brand-panel-edge", "bg", 1.3],
  ["brand-panel-edge", "brand-panel", 1.3],
  ["qr-fg", "qr-bg", 7],
  ["cover-slate-fg", "cover-slate-bg", 4.5],
  // The switch's thumb on its track, on and off.
  ["surface", "text", 3],
  ["text-muted", "surface-muted", 3],
  // The level badge, and the category icon on the light of the placeholder (ui-spec 7.2).
  ...GOLDS.map((gold): [string, string, number] => ["on-level", gold, 4.5]),
  // Card text over its star dust.
  ...GOLDS.flatMap((gold): [string, string, number][] => [
    ["text", `surface+${gold}-dust`, 4.5],
    ["text-muted", `surface+${gold}-dust`, 4.5],
  ]),
  // A hovered, pressed or selected sidebar item with its aurora: the label, the 4 px dot and both
  // ends of the selection line.
  ...GLASSES.flatMap((glass) =>
    FILLS.flatMap((fill) =>
      ["aurora-side-teal", "aurora-side-violet"].flatMap((light): [string, string, number][] => [
        ["text", `${glass}+${fill}+${light}`, 4.5],
        ["teal", `${glass}+${fill}+${light}`, 3],
      ]),
    ),
  ),
  ...GLASSES.flatMap((glass): [string, string, number][] => [
    ["violet", `${glass}+glass-fill-selected`, 3],
  ]),
  // The edge that replaces a card's outline on focus and with reduced motion, at both ends, and the
  // light around a hovered card at the pointer. Card text stays on its own surface.
  ["teal", "bg", 3],
  ["violet", "bg", 3],
  ["aurora-near-teal", "bg", 2],
  ["aurora-near-violet", "bg", 1.3],
  // The placeholder's stars are drawn, not read, but must be there in both themes.
  ["sky-star", "sky", 7],
  // The radar's line and dots on the chart card.
  ["teal", "surface", 3],
  // Heatmap steps with attendance, on the chart card (non-text, 3:1). The empty step is exempt.
  ...[1, 2, 3, 4].map((step): [string, string, number] => [`heat-${step}`, "surface", 3]),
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

/** A host's photo can be anything, so these hold on a pure white and a pure black one. */
describe("on a photo (ui-spec 3.2, 7.2)", () => {
  /** How black one of the layers is, from 0 to 1. */
  const black = (name: string) =>
    Number(tokensCss.match(new RegExp(`--${name}: rgb\\(0 0 0 / ([\\d.]+)\\);`))?.[1]);
  /** A photo of one colour: 255 is white and 0 is black. */
  const photo = (shade: number) => over([shade, shade, shade], 1, light.bg);

  it("white text reaches 4.5:1 on the lightest part of the veil, over a white photo", () => {
    expect(black("photo-veil")).toBeGreaterThanOrEqual(0.6);
    expect(black("photo-veil-deep")).toBeGreaterThanOrEqual(black("photo-veil"));
    const lightest = over([0, 0, 0], black("photo-veil"), photo(255));
    expect(contrast(light["on-photo"], lightest)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(Object.entries(themes))("%s: a control's glass holds its text", (_theme, values) => {
    const share = Number(
      tokensCss.match(/--glass-photo: color-mix\(in srgb, var\(--surface\) (\d+)%/)?.[1],
    );
    const surface = [1, 3, 5].map((i) => parseInt(values.surface.slice(i, i + 2), 16));
    for (const shade of [255, 0]) {
      const shaded = over([0, 0, 0], black("photo-shade"), photo(shade));
      const glass = over(surface, share / 100, shaded);
      expect(contrast(values.text, glass), `on ${shade}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

/** OKLab a (green to red) and b (blue to yellow) of a hex colour. */
function oklab(hex: string): { a: number; b: number } {
  const [red, green, blue] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  return {
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

/** Largest chroma of a neutral, and how far a neutral may lean to blue (OKLab). */
const MAX_CHROMA = 0.01;
const MAX_BLUE = 0.0055;

describe("neutral palette (D-14, D-32)", () => {
  it.each(Object.entries(themes))(
    "%s: only status colours, teal, violet and the level golds carry hue",
    (_theme, values) => {
      const hued = Object.entries(values)
        .filter(([name]) => !HUED.test(name) && !/-dust$|aurora-/.test(name))
        .map(([name, hex]) => ({ name, hex, ...oklab(hex) }))
        .filter(({ a, b }) => Math.hypot(a, b) > MAX_CHROMA || b < -MAX_BLUE)
        .map(({ name, hex, a, b }) => `--${name}: ${hex} (a ${a.toFixed(4)}, b ${b.toFixed(4)})`);
      expect(
        hued,
        "Colour token with a hue. Root cause: the palette is neutral (D-14, D-32); only success, warning, danger, teal, violet and the level golds carry hue, and nothing leans to blue. Fix: use a neutral from ui-spec 3.1 in src/styles/tokens.css; another accent needs the owner's approval and a change to this test.",
      ).toEqual([]);
    },
  );

  it.each(Object.entries(themes))(
    "%s: the top heatmap step is the main text colour",
    (_, values) => {
      expect(values["heat-4"]).toBe(values.text);
    },
  );

  it("dark theme is pure black", () => {
    expect(luminance(themes.dark.bg)).toBe(0);
  });
});

describe("radius classes", () => {
  it("uses only radii that exist", () => {
    const scale = [...tokensCss.matchAll(/--radius-(\w+):/g)].map(([, name]) => name);
    expect(scale).toEqual(["xs", "sm", "md", "lg", "xl"]);
    const offenders = Object.entries(sources).flatMap(([path, source]) =>
      [...source.matchAll(/\brounded-(?:[trblse]{1,2}-)?(\w+)\b/g)]
        .filter(([, name]) => name && ![...scale, "full", "none"].includes(name))
        .map(([name]) => `${path}: ${name}`),
    );
    expect(
      offenders,
      "Radius class without a token. Root cause: Tailwind makes no rule for it, so the corner is square. Fix: use a radius from ui-spec 3.4.",
    ).toEqual([]);
  });
});

/** ui-spec 3.3: size and line height in px, on a phone and from 768 px. */
const TYPE: Record<string, [phone: [number, number], wide: [number, number]]> = {
  display: [
    [36, 40],
    [44, 48],
  ],
  h1: [
    [27, 34],
    [32, 38],
  ],
  h2: [
    [22, 28],
    [22, 28],
  ],
  h3: [
    [17, 24],
    [17, 24],
  ],
  body: [
    [16, 24],
    [14, 21],
  ],
  label: [
    [14, 20],
    [14, 20],
  ],
  meta: [
    [14, 20],
    [13, 18],
  ],
  small: [
    [12, 16],
    [12, 16],
  ],
  count: [
    [11, 16],
    [11, 16],
  ],
};

describe("type roles (ui-spec 3.3)", () => {
  const [phone, wide] = tokensCss.split("@media (min-width: 48rem)");
  const px = (css: string, name: string) => {
    const rem = css.match(new RegExp(`--type-${name}: ([\\d.]+)rem;`))?.[1];
    return rem === undefined ? undefined : Number(rem) * 16;
  };

  it.each(Object.entries(TYPE))("%s has the sizes of the spec", (role, [small, large]) => {
    const line = `${role}-line`;
    expect([px(phone, role), px(phone, line)]).toEqual(small);
    expect([px(wide, role) ?? small[0], px(wide, line) ?? small[1]]).toEqual(large);
  });

  // Each role says so itself: small text inside a large number would inherit its tight spacing.
  it.each(Object.keys(TYPE))("%s sets its own letter spacing", (role) => {
    const spacing = cssFiles["./globals.css"].match(
      new RegExp(`--text-${role}--letter-spacing: ([^;]+);`),
    )?.[1];
    expect(spacing).toBe(["display", "h1", "h2"].includes(role) ? "var(--type-tracking)" : "0em");
  });

  it("is the only scale: no other size, weight or typeface class is used", () => {
    const roles = Object.keys(TYPE);
    const offenders = Object.entries(sources)
      .filter(([path]) => !/\.test\./.test(path))
      .flatMap(([path, source]) =>
        [
          ...source.matchAll(
            /(?<![\w-])(?:text-(?:\d?xs|sm|base|lg|\d?xl)|font-(?:display|bold|extrabold|black|mono)|tracking-\w+|leading-\w+)\b/g,
          ),
        ].map(([name]) => `${path}: ${name}`),
      );
    expect(
      offenders,
      `Type class outside the scale. Root cause: ui-spec 3.3 has nine roles and one typeface, 600 at most. Fix: use text-${roles.join(", text-")}; each sets the size, the line height and the weight.`,
    ).toEqual([]);
  });
});

/** The names a keyframe or a transition may change: nothing that lays out or draws again. */
describe("motion (ui-spec 3.7)", () => {
  const motionCss = cssFiles["./motion.css"].replaceAll("\r\n", "\n");
  const [moving, reduced] = motionCss.split(/\n@media \(prefers-reduced-motion: reduce\) \{/);
  const frames = (css: string) =>
    new Map(
      [...css.matchAll(/@keyframes ([\w-]+) \{([\s\S]*?\n\s*\})\n\s*\}/g)].map(([, name, body]) => [
        name,
        [...body.matchAll(/^\s*([\w-]+):/gm)].map(([, property]) => property),
      ]),
    );

  it("has the timings of the spec", () => {
    const timing = (name: string) =>
      tokensCss.match(new RegExp(`--motion-${name}: (\\d+)ms;`))?.[1];
    expect({
      state: timing("state"),
      press: timing("press"),
      page: timing("page"),
      popover: timing("popover"),
      toast: timing("toast"),
      dialog: timing("dialog"),
      dialogExit: timing("dialog-exit"),
      progress: timing("progress"),
      card: timing("card"),
      heatmap: timing("heatmap"),
      join: timing("join"),
      panel: timing("panel"),
      sweep: timing("sweep"),
      photo: timing("photo"),
    }).toEqual({
      state: "150",
      press: "100",
      page: "180",
      popover: "220",
      toast: "250",
      dialog: "320",
      dialogExit: "200",
      progress: "280",
      card: "320",
      heatmap: "400",
      join: "700",
      panel: "400",
      sweep: "600",
      photo: "200",
    });
  });

  it("animates transform and opacity only", () => {
    const all = frames(moving);
    expect(all.size).toBeGreaterThan(10);
    for (const [name, properties] of all)
      expect(
        properties.filter((property) => !["opacity", "transform"].includes(property)),
        `${name} changes a property that makes the browser lay out or draw on every frame`,
      ).toEqual([]);
  });

  it("only fades with reduced motion", () => {
    const fades = frames(reduced);
    for (const [name, properties] of fades)
      expect(new Set(properties), name).toEqual(new Set(["opacity"]));
    const moves = [...frames(moving)]
      .filter(([, properties]) => properties.includes("transform"))
      .map(([name]) => name);
    // These two loop; with reduced motion they are switched off instead.
    expect(moves.filter((name) => !fades.has(name))).toEqual(["starlight", "twinkle"]);
  });
});

describe("raw colours in CSS", () => {
  it("finds the CSS files", () => {
    expect(Object.keys(cssFiles)).toEqual(
      expect.arrayContaining(["./tokens.css", "./globals.css", "./aurora.css", "./motion.css"]),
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
