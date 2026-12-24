// One press of Publish, after the web's features/create/publish.ts: make the venue if it is new, make
// the draft activity, publish it. Every step is saved first, so a retry never makes a second activity:
// an unanswered create is sent again with its own key and body, and an unanswered publish is settled
// by reading the activity. tests/mobile/create-publish.test.mjs covers the rules.
import type { components } from "@gatherx/api-client";
import { fromLocalInput } from "@gatherx/i18n/time";

import type { Activity } from "../../lib/models";
import { activityTimes, feeMinorUnits, type CreateValues } from "../../lib/schemas";
import type { LocalDraft } from "./draft";
import { CreateFailure } from "./failure";

type Schemas = components["schemas"];

export type CreateRequests = {
  createVenue: (body: Schemas["VenueCreate"]) => Promise<{ id: string }>;
  createDraft: (body: Schemas["ActivityCreate"], key: string) => Promise<Activity>;
  publishDraft: (id: string, version: number, hostPlays: boolean) => Promise<Activity>;
  readActivity: (id: string) => Promise<Activity>;
  newKey: () => string;
};

/** Wall-clock date and time in Malaysia time to a UTC instant (the venue's zone). */
export const toInstant = (date: string, time: string) => fromLocalInput(`${date}T${time}`);

export function venueBody(values: CreateValues): Schemas["VenueCreate"] {
  return { area_id: values.area_id, name: values.venue.trim(), address: values.address.trim() };
}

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
    level: values.level,
    venue_id: venueId,
    visibility: values.visibility ?? "public",
    payment_note: values.paid && note ? note : null,
    ...(values.gear_items?.length ? { gear_items: values.gear_items } : {}),
  };
}

/** Returns the published activity; `save` keeps each step before the next request goes out. */
export async function createAndPublish(draft: LocalDraft, save: (draft: LocalDraft) => void, send: CreateRequests): Promise<Activity> {
  const { values } = draft;
  let { server, request } = draft;
  if (!server) {
    if (!request) {
      const venueId = values.venue_id || (await send.createVenue(venueBody(values))).id;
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
    if (created.status === "published") return created;
  }
  try {
    return await send.publishDraft(server.id, server.version, values.host_plays);
  } catch (cause) {
    const refused = cause instanceof CreateFailure && (cause.code === "RSVP_TIME_CONFLICT" || cause.code === "EMAIL_NOT_VERIFIED");
    if (!(cause instanceof CreateFailure) || refused) throw cause;
    const current = await send.readActivity(server.id);
    if (current.status === "published") return current;
    save({ values, server: { id: server.id, version: current.version } });
    throw cause;
  }
}

/** Venue, address and area, without the area again when the address already ends with it. */
export function placeLine(venue: string, address: string, area: string): string {
  const repeated = area !== "" && address.toLowerCase().endsWith(area.toLowerCase());
  return [venue, address, repeated ? "" : area].filter(Boolean).join(", ");
}
