import { activityTimes, feeMinorUnits, type WebFormValues } from "../../lib/schemas";
import type { Schemas } from "../../lib/api";
import { fromLocalInput } from "../../lib/time";
import {
  createDraft,
  CreateFailure,
  createVenue,
  publishDraft,
  readActivity,
  type Activity,
  type SavedVenue,
} from "./api";
import type { LocalDraft } from "./draft";

/** Wall-clock date and time in Malaysia time to a UTC instant (the venue's zone). */
export const toInstant = (date: string, time: string) => fromLocalInput(`${date}T${time}`);

export type PublishOutcome =
  | { kind: "published"; activity: Activity }
  /** An earlier create got no clear answer: these drafts may be it. Nothing was sent. */
  | { kind: "unresolved" }
  /** The place's name is already saved with another address. Nothing was created. */
  | { kind: "address_conflict"; venue: SavedVenue };

/** The POST /activities body for valid form values. */
export function activityBody(values: WebFormValues, venueId: string): Schemas["ActivityCreate"] {
  const times = activityTimes(values, toInstant);
  if (!times) throw new CreateFailure("activity:create.failed");
  const note = values.payment_note.trim();
  const meeting_point = values.meeting_point.trim();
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
    level: values.level,
    venue_id: venueId,
    visibility: values.visibility ?? "public",
    payment_note: values.paid && note ? note : null,
    ...(meeting_point ? { meeting_point } : {}),
    ...(values.tags.length ? { tags: values.tags } : {}),
    ...(values.teams_enabled ? { teams_enabled: true } : {}),
    ...(values.gear_items?.length ? { gear_items: values.gear_items } : {}),
  };
}

/** Persist the exact request before sending it. A retry can outlive this page or tab. */
export async function createAndPublish(
  draft: LocalDraft,
  save: (draft: LocalDraft) => void,
): Promise<PublishOutcome> {
  const { values } = draft;
  let { server, request } = draft;
  if (server && draft.published) {
    return { kind: "published", activity: await readActivity(server.id) };
  }
  if (!server) {
    if (draft.pending && !request) return { kind: "unresolved" };
    if (!request) {
      let venueId = values.venue_id;
      if (!venueId) {
        const venue = await createVenue({
          area_id: values.area_id,
          name: values.venue.trim(),
          address: values.address.trim(),
        });
        if (venue.address_conflict) return { kind: "address_conflict", venue };
        venueId = venue.id;
      }
      request = { key: crypto.randomUUID(), body: activityBody(values, venueId) };
    }
    save({ values, request, pending: true });
    let created: Activity;
    try {
      created = await createDraft(request.body, request.key);
    } catch (cause) {
      if (!(cause instanceof CreateFailure && cause.uncertain)) save({ values });
      throw cause;
    }
    server = { id: created.id, version: created.version, slug: created.public_slug };
    if (created.status === "published") {
      save({ values, server, published: true });
      return { kind: "published", activity: created };
    }
    save({ values, server });
  }
  try {
    const activity = await publishDraft(server.id, server.version, values.host_plays);
    save({ values, server, published: true });
    return { kind: "published", activity };
  } catch (cause) {
    const settled =
      cause instanceof CreateFailure &&
      cause.code !== "RSVP_TIME_CONFLICT" &&
      cause.code !== "EMAIL_NOT_VERIFIED";
    if (!settled) throw cause;
    const current = await readActivity(server.id);
    const latest = { ...server, version: current.version };
    const published = current.status === "published";
    save({ values, server: latest, published });
    if (published) return { kind: "published", activity: current };
    throw cause;
  }
}

/** Venue, address and area, without the area again when the address already ends with it. */
export function placeLine(venue: string, address: string, area: string): string {
  const repeated = area !== "" && address.toLowerCase().endsWith(area.toLowerCase());
  return [venue, address, repeated ? "" : area].filter(Boolean).join(", ");
}
