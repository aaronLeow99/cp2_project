import { z } from "zod";
import { gearInputs } from "./gear";
import { schemaMessages as m } from "./messages";

/**
 * Create page limits (web_architecture section 10, T-W3.01). The API checks only the order rules
 * (end after start, minimum <= maximum players and level); these are the form's own bounds.
 */
export const CREATE_LIMITS = {
  title: { min: 3, max: 80 },
  description: 1000,
  spots: { min: 2, max: 100 },
  waitlist: { min: 0, max: 50 },
  level: { min: 1, max: 5 },
  fee: { min: 1, max: 500 },
  leadMinutes: 60,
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
  skill_min: whole(L.level.min, L.level.max, m.createLevel),
  skill_max: whole(L.level.min, L.level.max, m.createLevel),
  paid: z.boolean(),
  fee: z.string(),
  payment_note: z.string(),
  host_plays: z.boolean(),
  gear_items: gearInputs.optional(),
});
export type CreateValues = z.infer<typeof createValues>;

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

/** The form schema, with the rules that need the clock and the venue's time zone. */
export function createSchema(
  now: () => Date,
  toInstant: ToInstant,
  original?: Pick<CreateValues, "date" | "start" | "end">,
) {
  return createValues.superRefine((values, ctx) => {
    const issue = (path: keyof CreateValues, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    const timeChanged = !original || values.date !== original.date ||
      values.start !== original.start || values.end !== original.end;
    if (timeChanged && values.date && values.start && values.end) {
      const times = activityTimes(values, toInstant);
      if (!times) {
        issue("start", m.required);
      } else {
        const starts = Date.parse(times.starts_at);
        if (starts < now().getTime() + (original ? 0 : L.leadMinutes) * 60_000)
          issue("start", m.createStart);
        if (Date.parse(times.ends_at) - starts > L.maxHours * 3_600_000)
          issue("end", m.createEnd);
      }
    }
    if (values.min_players > values.max_players)
      issue("min_players", m.createMin);
    if (values.skill_min > values.skill_max) issue("skill_max", m.createLevel);
    if (feeMinorUnits(values) === null) issue("fee", m.createFee);
  });
}
