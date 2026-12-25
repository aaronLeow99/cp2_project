// One press of Publish, after the web's features/create/publish.ts: make the venue if it is new, make
// the draft activity, publish it. Every step is saved first, so a retry never makes a second activity:
// an unanswered create is sent again with its own key and body, and an unanswered publish is settled
// by reading the activity. tests/mobile/create-publish.test.mjs covers the rules.
import type { components } from "@gatherx/api-client";
import { fromLocalInput } from "@gatherx/i18n/time";

import type { Activity } from "../../lib/models";
import { activityTimes, feeMinorUnits, type ActivityFormValues } from "../../lib/schemas";
import type { LocalDraft } from "./draft";
import { CreateFailure } from "./failure";

type Schemas = components["schemas"];
/** `address_conflict`: this name is already saved in the area, with the address in the answer. */
export type SavedVenue = Schemas["VenueCreated"];

export type CreateRequests = {
  createVenue: (body: Schemas["VenueCreate"]) => Promise<SavedVenue>;
  createDraft: (body: Schemas["ActivityCreate"], key: string) => Promise<Activity>;
  publishDraft: (id: string, version: number, hostPlays: boolean) => Promise<Activity>;
  readActivity: (id: string) => Promise<Activity>;
  newKey: () => string;
};

export type PublishOutcome =
  | { kind: "published"; activity: Activity }
  /** The place's name is already saved with another address. Nothing was created. */
  | { kind: "address_conflict"; venue: SavedVenue };

/** Wall-clock date and time in Malaysia time to a UTC instant (the venue's zone). */
export const toInstant = (date: string, time: string) => fromLocalInput(`${date}T${time}`);

export function venueBody(values: ActivityFormValues): Schemas["VenueCreate"] {
  return { area_id: values.area_id, name: values.venue.trim(), address: values.address.trim() };
}

/** The POST /activities body for valid form values. */
export function activityBody(values: ActivityFormValues, venueId: string): Schemas["ActivityCreate"] {
  const times = activityTimes(values, toInstant);
  if (!times) throw new CreateFailure("activity:create.failed");
  const note = values.payment_note.trim();
  const meetingPoint = values.meeting_point.trim();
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
    ...(meetingPoint ? { meeting_point: meetingPoint } : {}),
    ...(values.tags.length ? { tags: values.tags } : {}),
    ...(values.gear_items?.length ? { gear_items: values.gear_items } : {}),
  };
}

/** `save` keeps each step before the next request goes out. */
export async function createAndPublish(draft: LocalDraft, save: (draft: LocalDraft) => void, send: CreateRequests): Promise<PublishOutcome> {
  const published = (activity: Activity): PublishOutcome => ({ kind: "published", activity });
  const { values } = draft;
  let { server, request } = draft;
  if (!server) {
    if (!request) {
      let venueId = values.venue_id;
      if (!venueId) {
        const venue = await send.createVenue(venueBody(values));
        if (venue.address_conflict) return { kind: "address_conflict", venue };
        venueId = venue.id;
      }
      request = { key: send.newKey(), body: activityBody(values, venueId) };
    }
    save({ values, request });
    let created: Activity;
    try {
      created = await send.createDraft(request.body, request.key);
    } catch (cause) {
      if (!(cause instanceof CreateFailure && cause.uncertain)) save({ values });
      throw cause;
    }
    server = { id: created.id, version: created.version };
    save({ values, server });
    if (created.status === "published") return published(created);
  }
  try {
    return published(await send.publishDraft(server.id, server.version, values.host_plays));
  } catch (cause) {
    const refused = cause instanceof CreateFailure && (cause.code === "RSVP_TIME_CONFLICT" || cause.code === "EMAIL_NOT_VERIFIED");
    if (!(cause instanceof CreateFailure) || refused) throw cause;
    const current = await send.readActivity(server.id);
    if (current.status === "published") return published(current);
    save({ values, server: { id: server.id, version: current.version } });
    throw cause;
  }
}

/** Venue, address and area, without the area again when the address already ends with it. */
export function placeLine(venue: string, address: string, area: string): string {
  const repeated = area !== "" && address.toLowerCase().endsWith(area.toLowerCase());
  return [venue, address, repeated ? "" : area].filter(Boolean).join(", ");
}
