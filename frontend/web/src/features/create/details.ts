import { activityTimes, feeMinorUnits, type WebFormValues } from "../../lib/schemas";
import { fromLocalInput, toLocalInput } from "../../lib/time";
import type { Activity } from "./api";

/** Wall-clock date and time in Malaysia time to a UTC instant (the venue's zone). */
export const toInstant = (date: string, time: string) => fromLocalInput(`${date}T${time}`);

/** An activity as the form shows it. The host's own seat is no part of it: it is chosen on publishing. */
export function valuesOf(activity: Activity): WebFormValues {
  const start = toLocalInput(activity.starts_at);
  return {
    title: activity.title,
    description: activity.description ?? "",
    category_id: activity.category_id,
    visibility: activity.visibility,
    date: start.slice(0, 10),
    start: start.slice(11),
    end: toLocalInput(activity.ends_at).slice(11),
    area_id: activity.venue.area_id,
    venue: activity.venue.name,
    address: activity.venue.address ?? "",
    venue_id: activity.venue.id,
    meeting_point: activity.meeting_point ?? "",
    tags: activity.tags ?? [],
    teams_enabled: activity.teams_enabled === true,
    min_players: activity.min_players,
    max_players: activity.max_players,
    waitlist: activity.waitlist_capacity,
    level: activity.level,
    paid: activity.fee_minor_units > 0,
    fee: String(activity.fee_minor_units / 100),
    payment_note: activity.payment_note ?? "",
    host_plays: false,
  };
}

/**
 * What an activity with these values says. The server trims texts, drops the note of a free activity
 * and answers with a saved venue's own spelling: none of that is a change.
 */
function meaning(values: WebFormValues): string {
  const times = activityTimes(values, toInstant);
  const fee = feeMinorUnits(values) ?? 0;
  return JSON.stringify([
    values.title.trim(),
    values.description.trim(),
    values.category_id,
    values.visibility ?? "public",
    times,
    values.area_id,
    values.venue.trim().toLowerCase(),
    values.address.trim(),
    values.meeting_point.trim(),
    [...values.tags].sort(),
    values.teams_enabled,
    values.min_players,
    values.max_players,
    values.waitlist,
    values.level,
    fee,
    fee ? values.payment_note.trim() : "",
  ]);
}

/**
 * The values to show for an activity that was read: the very same object while it still says what the
 * host sees, otherwise the server's. The host's seat and the gear, which the activity does not name,
 * stay as they are on this device.
 */
export function shownValues(values: WebFormValues, now: Activity): WebFormValues {
  const next = { ...values, ...valuesOf(now), host_plays: values.host_plays };
  return meaning(next) === meaning(values) ? values : next;
}
