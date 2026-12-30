// The gold and the dots of each activity level (ui-spec 3.1, 7.2). Gold shows the level and nothing
// else, and the level's name is always written beside it.
import type { ActivityLevel } from "../lib/activity-facts";
import type { Palette } from "./tokens";

export const LEVELS: Record<ActivityLevel, { gold: keyof Palette; dots: number }> = {
  all_levels: { gold: "levelAll", dots: 0 },
  beginner: { gold: "levelBeginner", dots: 1 },
  intermediate: { gold: "levelIntermediate", dots: 2 },
  advanced: { gold: "levelAdvanced", dots: 3 },
};
