// What an edit sends, after the web's ActivityEditor: only the fields that changed, so an edit never
// writes back a value someone else has changed since. tests/mobile/manage-patch.test.mjs covers it.
import type { components } from "@gatherx/api-client";

import type { Activity } from "../../lib/models";
import { activityTimes, feeMinorUnits, teamsPossible, type WebFormValues } from "../../lib/schemas";
import { valuesFor } from "../create/draft";
import { toInstant } from "../create/publish";

export type ActivityPatch = components["schemas"]["ActivityPatch"];

export const VISIBILITIES = ["invite_only", "unlisted", "public"] as const;
export type Visibility = (typeof VISIBILITIES)[number];

/** A published activity can only become more visible; a draft can be anything. */
export function allowedVisibilities(activity: Pick<Activity, "status" | "visibility">): readonly Visibility[] {
  return activity.status === "draft" ? VISIBILITIES : VISIBILITIES.slice(VISIBILITIES.indexOf(activity.visibility));
}

/** Whether the category in the form asks for a level. A retired one is in no list, but the activity knows its own. */
export const asksLevelIn = (
  activity: Pick<Activity, "category_id" | "asks_level">,
  categoryId: string,
  categories: readonly { id: string; asks_level: boolean }[] | undefined,
): boolean | undefined => (categoryId === activity.category_id ? activity.asks_level : categories?.find(({ id }) => id === categoryId)?.asks_level);

/** The changed fields and the version they were read at, or null when nothing changed. */
export function activityPatch(base: Activity, values: WebFormValues, venueId: string, asksLevel: boolean | undefined): ActivityPatch | null {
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
  // Left out where teams are not possible: the server then turns them off by itself.
  if (teamsPossible(asksLevel, values.max_players) && values.teams_enabled !== before.teams_enabled) patch.teams_enabled = values.teams_enabled;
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

/**
 * What an edit starts from: the version that filled the form, or a newer one that would fill it in the same way. A new
 * photo makes such a version (ADR 0031), and is no reason to stop the host.
 */
export function baseOf(filled: Activity, latest: Activity): Activity {
  const same = JSON.stringify(valuesFor(latest)) === JSON.stringify(valuesFor(filled));
  return latest.version > filled.version && same ? latest : filled;
}

/**
 * Sends an edit. When the server has a newer version that the page does not know yet, such as after another photo on
 * another device, and nothing in the form has changed in it, the edit goes once more, for that version.
 */
export async function sendEdit(
  base: Activity,
  send: (base: Activity) => Promise<unknown>,
  { isStale, readLatest }: { isStale: (cause: unknown) => boolean; readLatest: () => Promise<Activity | null> },
): Promise<void> {
  try {
    await send(base);
  } catch (cause) {
    const latest = isStale(cause) ? await readLatest() : null;
    const next = latest ? baseOf(base, latest) : base;
    if (next === base) throw cause;
    await send(next);
  }
}
