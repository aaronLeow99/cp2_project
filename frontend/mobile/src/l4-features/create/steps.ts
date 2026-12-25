// The three steps of the Create and Edit forms (LAYOUT, Android part), and which field is where.
import type { ActivityFormValues } from "../../lib/schemas";

export type Step = 0 | 1 | 2;
export const LAST_STEP: Step = 2;

export const STEP_FIELDS: readonly (readonly (keyof ActivityFormValues)[])[] = [
  ["title", "category_id", "level", "description"],
  ["date", "start", "end", "venue", "venue_id", "area_id", "address", "meeting_point"],
  ["max_players", "host_plays", "paid", "fee", "payment_note", "tags", "gear_items", "min_players", "waitlist", "visibility"],
];

/** The fields a person types in. The others are pressed or open a sheet, which a missing answer does not do by itself. */
const TYPED: ReadonlySet<keyof ActivityFormValues> = new Set(["title", "description", "address", "meeting_point", "max_players", "fee", "payment_note", "min_players", "waitlist"]);

/** The field to put the cursor in after a failed check: the first one with an error, if it is typed. */
export function fieldToFocus(fields: readonly (keyof ActivityFormValues)[], hasError: (field: keyof ActivityFormValues) => boolean): keyof ActivityFormValues | null {
  const first = fields.find(hasError);
  return first !== undefined && TYPED.has(first) ? first : null;
}

/** The fields whose message comes from the form's own rules; a message from the server has no type and stays. */
export function shownErrors(fields: readonly (keyof ActivityFormValues)[], errorOf: (field: keyof ActivityFormValues) => { type?: unknown } | undefined): (keyof ActivityFormValues)[] {
  return fields.filter((field) => Boolean(errorOf(field)?.type));
}

/** The first step with a field that needs fixing, or null. */
export function firstStepWithError(errors: Partial<Record<keyof ActivityFormValues, unknown>>): Step | null {
  const index = STEP_FIELDS.findIndex((fields) => fields.some((field) => errors[field] !== undefined));
  return index === -1 ? null : (index as Step);
}
