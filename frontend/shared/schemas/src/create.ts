import { z } from "zod";
import { gearInputs } from "./gear";
import { schemaMessages as m } from "./messages";

/**
 * The limits of the activity form, the same as the API's (backend, modules/activities/limits.py
 * and schemas.py). The API checks them again on every write.
 */
export const CREATE_LIMITS = {
  title: { min: 2, max: 80 },
  description: 1000,
  venue: 120,
  address: 300,
  meetingPoint: 200,
  paymentNote: 500,
  tags: 5,
  spots: { min: 2, max: 100 },
  waitlist: { min: 0, max: 50 },
  /** Teams need room for two teams of two (ADR 0030). */
  teamsFrom: 4,
  fee: { min: 1, max: 500 },
  leadMinutes: 15,
  aheadDays: 180,
  maxHours: 12,
} as const;

const L = CREATE_LIMITS;
const whole = (min: number, max: number, message: string) =>
  z.number({ error: message }).int(message).min(min, message).max(max, message);
const filled = z.string().trim().min(1, m.required);
/** RM with up to two decimals, for example "12" or "12.50". */
const MONEY = /^\d{1,3}(\.\d{1,2})?$/;

/** The create form. Dates and times are the venue's wall clock (Malaysia time). */
export const createValues = z.object({
  visibility: z.enum(["public", "unlisted", "invite_only"]).optional(),
  title: z
    .string()
    .trim()
    .min(L.title.min, m.createTitle)
    .max(L.title.max, m.createTitle),
  category_id: z.string().min(1, m.required),
  description: z.string().max(L.description, m.tooLong),
  date: z.string().min(1, m.required),
  start: z.string().min(1, m.required),
  end: z.string().min(1, m.required),
  area_id: z.string().min(1, m.required),
  venue: filled,
  address: filled,
  /** A venue the user can already use; empty for a new venue name. */
  venue_id: z.string(),
  max_players: whole(L.spots.min, L.spots.max, m.createSpots),
  min_players: z
    .number({ error: m.createMin })
    .int(m.createMin)
    .min(1, m.createMin),
  waitlist: whole(L.waitlist.min, L.waitlist.max, m.createWaitlist),
  /** The host's level for the activity, in every category; All levels by default (ADR 0026). */
  level: z.enum(["all_levels", "beginner", "intermediate", "advanced"]),
  paid: z.boolean(),
  fee: z.string(),
  payment_note: z.string(),
  host_plays: z.boolean(),
  gear_items: gearInputs.optional(),
});
export type CreateValues = z.infer<typeof createValues>;

/**
 * The form with the fields only the web has so far. They are not in `createValues`: the App reads
 * its saved drafts by exactly those fields, so a new one there would lose the drafts on phones.
 */
export const activityFormValues = createValues.extend({
  /** Where to meet at the place; only the host and members see it (INV-20). */
  meeting_point: z.string().trim().max(L.meetingPoint, m.tooLong),
  /** Codes from the tag catalogue that apply to the category. */
  tags: z.array(z.string()).max(L.tags),
});
export type ActivityFormValues = z.infer<typeof activityFormValues>;

/** The web's form: teams are not in the App yet, and its form must name every field it is given. */
export const webFormValues = activityFormValues.extend({
  /** Whether the host forms teams (ADR 0030); see `teamsPossible`. */
  teams_enabled: z.boolean(),
});
export type WebFormValues = z.infer<typeof webFormValues>;

/** Teams need a category that asks for a level and enough spots. Elsewhere the API refuses them. */
export const teamsPossible = (asksLevel: boolean | undefined, spots: number) =>
  asksLevel === true && spots >= L.teamsFrom;

/** Wall-clock date and time to a UTC ISO instant, or null; the app passes its zone helper. */
export type ToInstant = (date: string, time: string) => string | null;

const DAY_MS = 86_400_000;

/**
 * The start and end instants. An end time at or before the start time is on the next day, so a
 * late game that ends after midnight needs only one date.
 */
export function activityTimes(
  values: Pick<CreateValues, "date" | "start" | "end">,
  toInstant: ToInstant,
): { starts_at: string; ends_at: string } | null {
  const starts = toInstant(values.date, values.start);
  const sameDay = toInstant(values.date, values.end);
  if (!starts || !sameDay) return null;
  const end = Date.parse(sameDay);
  const ends = end > Date.parse(starts) ? end : end + DAY_MS;
  return { starts_at: starts, ends_at: new Date(ends).toISOString() };
}

/** The fee in sen: 0 when free, null when the paid amount is not a valid RM 1 to 500. */
export function feeMinorUnits(
  values: Pick<CreateValues, "paid" | "fee">,
): number | null {
  if (!values.paid) return 0;
  const fee = values.fee.trim();
  if (!MONEY.test(fee)) return null;
  const sen = Math.round(Number(fee) * 100);
  return sen >= L.fee.min * 100 && sen <= L.fee.max * 100 ? sen : null;
}

/** What an edit starts from. The API checks only what an edit changes, and so does the form. */
type Original = Pick<CreateValues, "date" | "start" | "end"> &
  Partial<Pick<CreateValues, "payment_note">>;

/** The rules that need the clock, the venue's time zone or more than one field. */
const formRules =
  (now: () => Date, toInstant: ToInstant, original?: Original) =>
  (values: CreateValues, ctx: z.RefinementCtx) => {
    const issue = (path: keyof CreateValues, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    const startChanged =
      !original || values.date !== original.date || values.start !== original.start;
    if ((startChanged || values.end !== original.end) && values.date && values.start && values.end) {
      const times = activityTimes(values, toInstant);
      if (!times) {
        issue("start", m.required);
      } else {
        const starts = Date.parse(times.starts_at);
        const ahead = starts - now().getTime();
        if (startChanged && (ahead < L.leadMinutes * 60_000 || ahead > L.aheadDays * DAY_MS))
          issue("start", m.createStart);
        if (Date.parse(times.ends_at) - starts > L.maxHours * 3_600_000)
          issue("end", m.createEnd);
      }
    }
    if (values.min_players > values.max_players)
      issue("min_players", m.createMin);
    if (feeMinorUnits(values) === null) issue("fee", m.createFee);
    // A saved venue keeps its name and address; only a new one is checked.
    if (!values.venue_id) {
      if (values.venue.trim().length > L.venue) issue("venue", m.tooLong);
      if (values.address.trim().length > L.address) issue("address", m.tooLong);
    }
    // A free activity has no payment note, whatever was typed before.
    if (
      values.paid &&
      values.payment_note !== original?.payment_note &&
      values.payment_note.trim().length > L.paymentNote
    )
      issue("payment_note", m.tooLong);
  };

/** The schema of the App's form. */
export function createSchema(now: () => Date, toInstant: ToInstant, original?: Original) {
  return createValues.superRefine(formRules(now, toInstant, original));
}

/** The schema of the App's form with a meeting point and tags. */
export function activityFormSchema(now: () => Date, toInstant: ToInstant, original?: Original) {
  return activityFormValues.superRefine(formRules(now, toInstant, original));
}

/** The schema of the web's form. */
export function webFormSchema(now: () => Date, toInstant: ToInstant, original?: Original) {
  return webFormValues.superRefine(formRules(now, toInstant, original));
}
