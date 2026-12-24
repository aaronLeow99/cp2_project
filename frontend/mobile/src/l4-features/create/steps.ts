// The three steps of the Create and Edit forms (LAYOUT, Android part), and which field is where.
import type { CreateValues } from "../../lib/schemas";

export type Step = 0 | 1 | 2;
export const LAST_STEP: Step = 2;

export const STEP_FIELDS: readonly (readonly (keyof CreateValues)[])[] = [
  ["title", "category_id", "level", "description"],
  ["date", "start", "end", "area_id", "venue", "address", "venue_id"],
  ["max_players", "min_players", "waitlist", "host_plays", "paid", "fee", "payment_note", "gear_items", "visibility"],
];

/** The fields a person types in. The others open a sheet, which a missing answer does not do by itself. */
const TYPED: ReadonlySet<keyof CreateValues> = new Set(["title", "description", "venue", "address", "max_players", "min_players", "fee", "payment_note"]);

/** The field to put the cursor in after a failed check: the first one with an error, if it is typed. */
export function fieldToFocus(fields: readonly (keyof CreateValues)[], hasError: (field: keyof CreateValues) => boolean): keyof CreateValues | null {
  const first = fields.find(hasError);
  return first !== undefined && TYPED.has(first) ? first : null;
}

/** The fields whose message comes from the form's own rules; a message from the server has no type and stays. */
export function shownErrors(fields: readonly (keyof CreateValues)[], errorOf: (field: keyof CreateValues) => { type?: unknown } | undefined): (keyof CreateValues)[] {
  return fields.filter((field) => Boolean(errorOf(field)?.type));
}

/** The first step with a field that needs fixing, or null. */
export function firstStepWithError(errors: Partial<Record<keyof CreateValues, unknown>>): Step | null {
  const index = STEP_FIELDS.findIndex((fields) => fields.some((field) => errors[field] !== undefined));
  return index === -1 ? null : (index as Step);
}
