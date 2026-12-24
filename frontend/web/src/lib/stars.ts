/**
 * Star drawings from a fixed seed (ui-spec 3.10, 7.2): the same text always gives the same stars.
 * Pure functions that return numbers and SVG path data; no browser APIs.
 */

/** Numbers from 0 to 1 that depend only on `seed` (FNV-1a into mulberry32). */
export function seeded(seed: string): () => number {
  let state = 2166136261;
  for (const letter of seed) state = Math.imul(state ^ (letter.codePointAt(0) ?? 0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** Roughly normal, from -1.5 to 1.5. */
const spread = (random: () => number) => random() + random() + random() - 1.5;

/** One dot per point: a zero-length line with a round cap, so a whole layer is one element. */
const dots = (points: [number, number][]) =>
  points.map(([x, y]) => `M${x.toFixed(1)} ${y.toFixed(1)}h0`).join("");

/** The placeholder's own size; the drawing scales to the card (16:9). */
export const CLUSTER_WIDTH = 320;
export const CLUSTER_HEIGHT = 180;

/** Star sizes from faint to bright, in the drawing's units. */
const MAGNITUDES = [
  { width: 1.1, opacity: 0.4 },
  { width: 1.6, opacity: 0.65 },
  { width: 2.3, opacity: 0.9 },
  { width: 3.2, opacity: 1 },
];

export type StarCluster = {
  /** The central light, as a share of the width and height. */
  x: number;
  y: number;
  /** The cluster's tilt in degrees and its flatness. */
  tilt: number;
  flat: number;
  /** Plain stars, faint to bright. */
  stars: { path: string; width: number; opacity: number }[];
  /** Stars near the centre, in the level gold. */
  golden: string;
  /** Thin cross spikes on the two brightest stars. */
  spikes: string;
};

/** A star cluster of its own for each activity: place, tilt, shape and stars all follow the id. */
export function starCluster(seed: string): StarCluster {
  const random = seeded(`${seed}-cluster`);
  const x = 0.26 + random() * 0.48;
  const y = 0.36 + random() * 0.26;
  const tilt = random() * 180;
  const flat = 0.38 + random() * 0.4;
  const size = 46 + random() * 34;
  const [cos, sin] = [Math.cos((tilt * Math.PI) / 180), Math.sin((tilt * Math.PI) / 180)];
  const layers: [number, number][][] = MAGNITUDES.map(() => []);
  const golden: [number, number][] = [];
  /** Stars outside the picture, or on the central light where the icon stands, are left out. */
  const place = (px: number, py: number, gold = false) => {
    const bright = random();
    if (px < 2 || py < 2 || px > CLUSTER_WIDTH - 2 || py > CLUSTER_HEIGHT - 2) return;
    if (Math.hypot(px - x * CLUSTER_WIDTH, py - y * CLUSTER_HEIGHT) < 26) return;
    if (gold) golden.push([px, py]);
    else layers[bright < 0.62 ? 0 : bright < 0.86 ? 1 : bright < 0.97 ? 2 : 3].push([px, py]);
  };
  for (let i = 0; i < 90; i++) place(random() * CLUSTER_WIDTH, random() * CLUSTER_HEIGHT);
  const members = 150 + Math.round(random() * 110);
  for (let i = 0; i < members; i++) {
    const along = spread(random) * size * 1.5;
    const across = spread(random) * size * flat;
    const px = x * CLUSTER_WIDTH + along * cos - across * sin;
    const py = y * CLUSTER_HEIGHT + along * sin + across * cos;
    place(px, py, i % 6 === 0);
  }
  // Two bright stars on opposite sides, clear of the central light and its icon.
  const turn = random() * Math.PI;
  const bright = [0, 1].map((side): [number, number, number] => {
    const angle = turn + side * Math.PI;
    const px = x * CLUSTER_WIDTH + Math.cos(angle) * (68 + random() * 40);
    const py = y * CLUSTER_HEIGHT + Math.sin(angle) * (44 + random() * 16);
    const clamp = (value: number, limit: number) => Math.min(limit - 14, Math.max(14, value));
    return [clamp(px, CLUSTER_WIDTH), clamp(py, CLUSTER_HEIGHT), side ? 6 : 10];
  });
  layers[3].push(...bright.map(([px, py]): [number, number] => [px, py]));
  return {
    x,
    y,
    tilt,
    flat,
    stars: MAGNITUDES.map((magnitude, index) => ({ ...magnitude, path: dots(layers[index]) })),
    golden: dots(golden),
    spikes: bright
      .map(
        ([px, py, arm]) =>
          `M${(px - arm).toFixed(1)} ${py.toFixed(1)}h${2 * arm}M${px.toFixed(1)} ${(py - arm).toFixed(1)}v${2 * arm}`,
      )
      .join(""),
  };
}

/** Star dust for the card's info area, in a 100 by 100 box that stretches to it: fine and coarse. */
export function starDust(seed: string): { fine: string; coarse: string } {
  const random = seeded(`${seed}-dust`);
  const points = (count: number) =>
    dots(Array.from({ length: count }, () => [random() * 100, random() * 100]));
  return { fine: points(60), coarse: points(12) };
}
