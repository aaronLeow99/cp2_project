import {
  Basketball,
  CircleDot,
  Dices,
  Feather,
  Footprints,
  Goal,
  Grid3x3,
  MicVocal,
  Mountain,
  Shapes,
  Trophy,
  Volleyball,
  type LucideIcon,
} from "lucide-react";

/**
 * Category icons and cover tints. `icon` and `cover_color_key` come from GET /categories (seeded,
 * frozen keys); the tints are tokens (D-14: low saturation, never the only category cue).
 */

const ICONS: Record<string, LucideIcon> = {
  goal: Goal,
  feather: Feather,
  dices: Dices,
  "grid-3x3": Grid3x3,
  // The seed says "dribbble"; lucide dropped brand icons, so basketball gets its own icon.
  dribbble: Basketball,
  volleyball: Volleyball,
  "circle-dot": CircleDot,
  trophy: Trophy,
  mountain: Mountain,
  footprints: Footprints,
  "mic-vocal": MicVocal,
};

/** The lucide icon for a category's icon key; a neutral shape for unknown keys. */
export function categoryIcon(key: string | undefined): LucideIcon {
  return (key && ICONS[key]) || Shapes;
}

export const COVER_KEYS = [
  "orange",
  "green",
  "violet",
  "teal",
  "slate",
  "rose",
  "blue",
  "amber",
] as const;
export type CoverKey = (typeof COVER_KEYS)[number];

// Whole class names, so Tailwind sees them.
const COVERS: Record<CoverKey, string> = {
  orange: "bg-cover-orange text-cover-orange-fg",
  green: "bg-cover-green text-cover-green-fg",
  violet: "bg-cover-violet text-cover-violet-fg",
  teal: "bg-cover-teal text-cover-teal-fg",
  slate: "bg-cover-slate text-cover-slate-fg",
  rose: "bg-cover-rose text-cover-rose-fg",
  blue: "bg-cover-blue text-cover-blue-fg",
  amber: "bg-cover-amber text-cover-amber-fg",
};

/** Background and text classes for a cover key; slate for unknown keys. */
export function coverClasses(key: string | undefined): string {
  return COVERS[
    (COVER_KEYS as readonly string[]).includes(key ?? "") ? (key as CoverKey) : "slate"
  ];
}
