import type { Schemas } from "../../lib/api";

/**
 * The gold of each activity level (ui-spec 3.1). Gold shows the level and nothing else. Whole class
 * names, so Tailwind sees them: `fill` is the badge, `scope` sets `--level` for the card's line,
 * star dust and placeholder light.
 */
export const LEVELS: Record<
  Schemas["ActivityView"]["level"],
  { fill: string; scope: string; dots: number }
> = {
  all_levels: { fill: "bg-level-all", scope: "[--level:var(--level-all)]", dots: 0 },
  beginner: { fill: "bg-level-beginner", scope: "[--level:var(--level-beginner)]", dots: 1 },
  intermediate: {
    fill: "bg-level-intermediate",
    scope: "[--level:var(--level-intermediate)]",
    dots: 2,
  },
  advanced: { fill: "bg-level-advanced", scope: "[--level:var(--level-advanced)]", dots: 3 },
};
