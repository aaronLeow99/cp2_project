import { seeded } from "./seeded";

/**
 * Draws the night sky of Home and the sign-in panel (ui-spec 3.10), once, on a transparent canvas:
 * tiny dim stars and a few bright ones, denser along one Milky Way band with a faint glow and darker
 * lanes, and thin cross spikes on the two brightest. Loaded on demand: it is decoration, so it must
 * not weigh on the first screen.
 */

type Rgb = [number, number, number];
const WHITE: Rgb = [244, 243, 238];
const COOL: Rgb = [214, 224, 246];
const WARM: Rgb = [255, 232, 196];
const HAZE: Rgb = [222, 220, 214];
const rgba = (rgb: Rgb, alpha: number) => `rgba(${rgb.join(",")},${alpha.toFixed(3)})`;

/** The band's slope, and where the two spiked stars may stand, as shares of width and height. */
export type Sky = {
  seed: string;
  /** Radians; negative rises to the right. */
  slope: number;
  /** The band's middle and half width as shares of the height. */
  middle: number;
  half: number;
  /** The two brightest stars. */
  spikes: [number, number][];
};

export function drawStarField(canvas: HTMLCanvasElement, sky: Sky): void {
  const width = Math.round(canvas.clientWidth);
  const height = Math.round(canvas.clientHeight);
  if (width === 0 || height === 0) return;
  const pen = canvas.getContext("2d");
  if (!pen) return;
  const density = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = width * density;
  canvas.height = height * density;
  pen.scale(density, density);
  const random = seeded(sky.seed);
  const slope = Math.tan(sky.slope);
  const half = height * sky.half;
  const bandY = (x: number) => height * sky.middle + slope * (x - width / 2);
  const glow = (x: number, y: number, radius: number, from: string, to: string) => {
    const light = pen.createRadialGradient(x, y, 0, x, y, radius);
    light.addColorStop(0, from);
    light.addColorStop(1, to);
    pen.fillStyle = light;
    pen.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  };
  const dot = (x: number, y: number, radius: number, colour: string) => {
    pen.fillStyle = colour;
    pen.beginPath();
    pen.arc(x, y, radius, 0, Math.PI * 2);
    pen.fill();
  };

  // The band: many faint patches of light, then darker lanes cut out of it.
  for (let i = 0; i < width / 5; i++) {
    const x = random() * width;
    const away = (random() + random() + random() - 1.5) * half * 0.9;
    const alpha = 0.02 + random() * 0.05 * Math.exp(-((away / half) ** 2));
    glow(x, bandY(x) + away, 14 + random() * 46, rgba(HAZE, alpha), rgba(HAZE, 0));
  }
  pen.globalCompositeOperation = "destination-out";
  for (let i = 0; i < width / 40; i++) {
    const x = random() * width;
    const y = bandY(x) + (random() - 0.5) * half * 0.6;
    glow(x, y, 10 + random() * 26, "rgba(0,0,0,0.55)", "rgba(0,0,0,0)");
  }
  pen.globalCompositeOperation = "source-over";

  // The stars: likelier near the band, and most of them very faint.
  const wanted = Math.round((width * height) / 70);
  for (let placed = 0, tries = 0; placed < wanted && tries < wanted * 12; tries++) {
    const x = random() * width;
    const y = random() * height;
    const away = (y - bandY(x)) / half;
    const weight = 0.2 + 1.3 * Math.exp(-(away ** 2)) + 0.5 * Math.exp(-((away / 0.35) ** 2));
    if (random() * 2 > weight) continue;
    placed++;
    const bright = random() ** 9;
    const tint = random();
    const colour = tint < 0.6 ? WHITE : tint < 0.82 ? COOL : WARM;
    const radius = 0.32 + bright * 0.95;
    const alpha = Math.min(1, 0.14 + random() * 0.3 + bright * 0.7);
    if (bright > 0.8) glow(x, y, radius * 5, rgba(colour, alpha * 0.28), rgba(colour, 0));
    dot(x, y, radius, rgba(colour, alpha));
  }

  // Thin crosses on the two brightest stars.
  sky.spikes.forEach(([left, top], index) => {
    const [x, y, arm] = [left * width, top * height, index === 0 ? 17 : 11];
    glow(x, y, 9, rgba(WHITE, 0.45), rgba(WHITE, 0));
    dot(x, y, 1.5, rgba(WHITE, 1));
    for (const [dx, dy] of [
      [arm, 0],
      [0, arm],
    ]) {
      const ray = pen.createLinearGradient(x - dx, y - dy, x + dx, y + dy);
      ray.addColorStop(0, rgba(WHITE, 0));
      ray.addColorStop(0.5, rgba(WHITE, 0.8));
      ray.addColorStop(1, rgba(WHITE, 0));
      pen.strokeStyle = ray;
      pen.lineWidth = 0.7;
      pen.beginPath();
      pen.moveTo(x - dx, y - dy);
      pen.lineTo(x + dx, y + dy);
      pen.stroke();
    }
  });
}
