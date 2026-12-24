// The three steps of the Create and Edit forms (LAYOUT, Android part), and which field is where.
import type { CreateValues } from "../../lib/schemas";

export type Step = 0 | 1 | 2;
export const LAST_STEP: Step = 2;

export const STEP_FIELDS: readonly (readonly (keyof CreateValues)[])[] = [
  ["title", "category_id", "level", "description"],
  ["date", "start", "end", "area_id", "venue", "address", "venue_id"],
  ["max_players", "min_players", "waitlist", "host_plays", "paid", "fee", "payment_note", "gear_items", "visibility"],
];

/** The first step with a field that needs fixing, or null. */
export function firstStepWithError(errors: Partial<Record<keyof CreateValues, unknown>>): Step | null {
  const index = STEP_FIELDS.findIndex((fields) => fields.some((field) => errors[field] !== undefined));
  return index === -1 ? null : (index as Step);
}
