// What an edit sends, after the web's ActivityEditor: only the fields that changed, so an edit never
// writes back a value someone else has changed since. tests/mobile/manage-patch.test.mjs covers it.
import type { components } from "@gatherx/api-client";
import { toLocalInput } from "@gatherx/i18n/time";

import type { Activity } from "../../lib/models";
import { activityTimes, feeMinorUnits, type ActivityFormValues } from "../../lib/schemas";
import { toInstant } from "../create/publish";

export type ActivityPatch = components["schemas"]["ActivityPatch"];

export const VISIBILITIES = ["invite_only", "unlisted", "public"] as const;
export type Visibility = (typeof VISIBILITIES)[number];

/** A published activity can only become more visible; a draft can be anything. */
export function allowedVisibilities(activity: Pick<Activity, "status" | "visibility">): readonly Visibility[] {
  return activity.status === "draft" ? VISIBILITIES : VISIBILITIES.slice(VISIBILITIES.indexOf(activity.visibility));
}

export function valuesFor(activity: Activity): ActivityFormValues {
  const start = toLocalInput(activity.starts_at);
  return {
    title: activity.title,
    description: activity.description,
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
    min_players: activity.min_players,
    max_players: activity.max_players,
    waitlist: activity.waitlist_capacity,
    level: activity.level,
    paid: activity.fee_minor_units > 0,
    fee: activity.fee_minor_units > 0 ? String(activity.fee_minor_units / 100) : "",
    payment_note: activity.payment_note ?? "",
    host_plays: false,
  };
}

/** The changed fields and the version they were read at, or null when nothing changed. */
export function activityPatch(base: Activity, values: ActivityFormValues, venueId: string): ActivityPatch | null {
  const before = valuesFor(base);
  const patch: Omit<ActivityPatch, "version"> = {};
  if (values.title.trim() !== base.title) patch.title = values.title.trim();
  if (values.description.trim() !== base.description) patch.description = values.description.trim();
  if (values.category_id !== base.category_id) patch.category_id = values.category_id;
  if (values.level !== base.level) patch.level = values.level;
  if (values.visibility && values.visibility !== base.visibility) patch.visibility = values.visibility;
  if (venueId !== base.venue.id) patch.venue_id = venueId;
  if (values.min_players !== base.min_players) patch.min_players = values.min_players;
  if (values.max_players !== base.max_players) patch.max_players = values.max_players;
  if (values.waitlist !== base.waitlist_capacity) patch.waitlist_capacity = values.waitlist;
  const fee = feeMinorUnits(values);
  if (fee !== null && fee !== base.fee_minor_units) patch.fee_minor_units = fee;
  // An empty text clears it. A free activity has no note: the server drops it with the price.
  const meetingPoint = values.meeting_point.trim() || null;
  if (meetingPoint !== (base.meeting_point ?? null)) patch.meeting_point = meetingPoint;
  const note = values.payment_note.trim() || null;
  if (values.paid && note !== (base.payment_note ?? null)) patch.payment_note = note;
  if (values.tags.join() !== (base.tags ?? []).join()) patch.tags = values.tags;
  const startChanged = values.date !== before.date || values.start !== before.start;
  if (startChanged || values.end !== before.end) {
    const times = activityTimes(values, toInstant);
    if (times) {
      if (startChanged) patch.starts_at = times.starts_at;
      patch.ends_at = times.ends_at;
    }
  }
  return Object.keys(patch).length > 0 ? { version: base.version, ...patch } : null;
}
