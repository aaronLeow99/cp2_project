import { activityTimes, feeMinorUnits, type CreateValues } from "@gatherx/schemas";
import type { Schemas } from "../../lib/api";
import { fromLocalInput } from "../../lib/time";
import {
  createDraft,
  CreateFailure,
  createVenue,
  matchingDrafts,
  publishDraft,
  readActivity,
  type Activity,
} from "./api";
import type { LocalDraft } from "./draft";

/** Wall-clock date and time in Malaysia time to a UTC instant (the venue's zone). */
export const toInstant = (date: string, time: string) => fromLocalInput(`${date}T${time}`);

export type PublishOutcome =
  | { kind: "published"; activity: Activity }
  /** An earlier create got no clear answer: these drafts may be it. Nothing was sent. */
  | { kind: "check"; drafts: Activity[] };

/** The POST /activities body for valid form values. */
export function activityBody(values: CreateValues, venueId: string): Schemas["ActivityCreate"] {
  const times = activityTimes(values, toInstant);
  if (!times) throw new CreateFailure("activity:create.failed");
  const note = values.payment_note.trim();
  return {
    category_id: values.category_id,
    title: values.title.trim(),
    description: values.description.trim(),
    starts_at: times.starts_at,
    ends_at: times.ends_at,
    min_players: values.min_players,
    max_players: values.max_players,
    waitlist_capacity: values.waitlist,
    fee_minor_units: feeMinorUnits(values) ?? 0,
    currency: "MYR",
    skill_min: values.skill_min,
    skill_max: values.skill_max,
    venue_id: venueId,
    visibility: "public",
    payment_note: values.paid && note ? note : null,
  };
}

/**
 * Creates the draft if the device has none yet, then publishes it (one UI action, T-W3.01).
 * `save` stores each step on the device first, so a failure can retry the same server draft:
 * - before create, the draft is marked pending; a create with no clear answer stays pending,
 *   and the next attempt lists the user's matching drafts instead of creating a second one;
 * - after create, the server id and version are kept and the form is locked;
 * - a publish that fails for another reason (no clear answer, a stale version) is settled by
 *   reading the draft: published means done; otherwise the current version is kept for a retry.
 */
export async function createAndPublish(
  draft: LocalDraft,
  save: (draft: LocalDraft) => void,
): Promise<PublishOutcome> {
  const { values } = draft;
  let server = draft.server;
  if (!server) {
    if (draft.pending) return { kind: "check", drafts: await matchingDrafts(values.title) };
    const venueId =
      values.venue_id ||
      (
        await createVenue({
          area_id: values.area_id,
          name: values.venue.trim(),
          address: values.address.trim(),
        })
      ).id;
    const body = activityBody(values, venueId);
    save({ values, pending: true });
    let created: Activity;
    try {
      created = await createDraft(body);
    } catch (cause) {
      if (!(cause instanceof CreateFailure && cause.uncertain)) save({ values });
      throw cause;
    }
    server = { id: created.id, version: created.version, slug: created.public_slug };
    save({ values, server });
  }
  try {
    return {
      kind: "published",
      activity: await publishDraft(server.id, server.version, values.host_plays),
    };
  } catch (cause) {
    const settled =
      cause instanceof CreateFailure &&
      cause.code !== "RSVP_TIME_CONFLICT" &&
      cause.code !== "EMAIL_NOT_VERIFIED";
    if (!settled) throw cause;
    const current = await readActivity(server.id);
    if (current.status === "published") return { kind: "published", activity: current };
    // Not published: keep the current version, so pressing Publish again sends it.
    save({ values, server: { ...server, version: current.version } });
    throw cause;
  }
}

/** Venue, address and area, without the area again when the address already ends with it. */
export function placeLine(venue: string, address: string, area: string): string {
  const repeated = area !== "" && address.toLowerCase().endsWith(area.toLowerCase());
  return [venue, address, repeated ? "" : area].filter(Boolean).join(", ");
}
