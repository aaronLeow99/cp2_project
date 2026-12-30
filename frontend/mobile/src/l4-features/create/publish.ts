// One press of Publish, after the web's features/create/publish.ts: make the venue if it is new, make
// the draft activity, send its photo, publish it. Every step is saved first, so a retry never makes a second activity:
// an unanswered create is sent again with its own key and body, and an unanswered publish is settled
// by reading the activity. A draft that was there before the press is read first: it can be edited
// in another place, and what is published is what the host has checked. tests/mobile/create-publish.test.mjs covers the rules.
import type { components } from "@gatherx/api-client";
import { fromLocalInput } from "@gatherx/i18n/time";
import type { File } from "expo-file-system";

import type { Activity } from "../../lib/models";
import { activityTimes, feeMinorUnits, teamsPossible, type WebFormValues } from "../../lib/schemas";
import { serverDraft, valuesFor, type LocalDraft } from "./draft";
import { CreateFailure, DraftChanged, PhotoFailure, STALE } from "./failure";
import { afterReading, bringPhoto, MOST_TRIES, type OnServer, type PhotoRequests } from "./photo-step";

type Schemas = components["schemas"];
/** `address_conflict`: this name is already saved in the area, with the address in the answer. */
export type SavedVenue = Schemas["VenueCreated"];

export type CreateRequests = PhotoRequests & {
  createVenue: (body: Schemas["VenueCreate"]) => Promise<SavedVenue>;
  createDraft: (body: Schemas["ActivityCreate"], key: string) => Promise<Activity>;
  publishDraft: (id: string, version: number, hostPlays: boolean) => Promise<Activity>;
  newKey: () => string;
};

export type PublishOutcome =
  | { kind: "published"; activity: Activity }
  /** The place's name is already saved with another address. Nothing was created. */
  | { kind: "address_conflict"; venue: SavedVenue };

/** Wall-clock date and time in Malaysia time to a UTC instant (the venue's zone). */
export const toInstant = (date: string, time: string) => fromLocalInput(`${date}T${time}`);

export function venueBody(values: WebFormValues): Schemas["VenueCreate"] {
  return { area_id: values.area_id, name: values.venue.trim(), address: values.address.trim() };
}

/** Without teams where the form no longer offers them: another category, or fewer spots. */
export const withPossibleTeams = (values: WebFormValues, asksLevel: boolean | undefined): WebFormValues => ({
  ...values,
  teams_enabled: values.teams_enabled && teamsPossible(asksLevel, values.max_players),
});

/** The POST /activities body for valid form values. */
export function activityBody(values: WebFormValues, venueId: string): Schemas["ActivityCreate"] {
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
    ...(values.teams_enabled ? { teams_enabled: true } : {}),
    ...(values.gear_items?.length ? { gear_items: values.gear_items } : {}),
  };
}

/** What the host is asked to check, apart from the seat, the gear and the photo. Both sides are tidied as for the server. */
function content(values: WebFormValues): string {
  const { tags = [], gear_items: _, ...body } = activityBody(values, "");
  // The server finds a saved place by its name in any case, and answers with its own spelling.
  return JSON.stringify([body, [...tags].sort(), values.area_id, values.venue.trim().toLowerCase(), values.address.trim()]);
}

/**
 * The draft after its activity was read. `changed`: its details are other ones than the host has seen, and the draft
 * now has those. Another photo or version alone is no change.
 */
export function afterRead(draft: OnServer, now: Activity, part?: Pick<File, "uri"> | null): { draft: OnServer; changed: boolean } {
  const read = afterReading(draft, now, part);
  const { values } = draft;
  const there = valuesFor(now);
  if (content(values) === content(there)) return { draft: read, changed: false };
  return { draft: { ...read, values: { ...there, host_plays: values.host_plays, gear_items: values.gear_items } }, changed: true };
}

/** The activity turned out to be published already: there is nothing left to do. */
class Published extends Error {
  readonly activity: Activity;

  constructor(activity: Activity) {
    super("published");
    this.activity = activity;
  }
}

/** `save` keeps each step before the next request goes out. `part` is the photo that `draft.photo` calls chosen. */
export async function createAndPublish(draft: LocalDraft, save: (draft: LocalDraft) => void, send: CreateRequests, part: File | null = null): Promise<PublishOutcome> {
  try {
    return await publishSteps(draft, save, send, part);
  } catch (cause) {
    if (cause instanceof Published) return { kind: "published", activity: cause.activity };
    throw cause;
  }
}

async function publishSteps(draft: LocalDraft, save: (draft: LocalDraft) => void, send: CreateRequests, part: File | null): Promise<PublishOutcome> {
  const { values } = draft;
  /** What a saved step keeps besides its own part. */
  const chosen: LocalDraft = { values, ...(draft.photo ? { photo: draft.photo } : {}) };
  let { server } = draft;
  let created: Activity | null = null;
  if (!server) {
    let { request } = draft;
    if (!request) {
      let venueId = values.venue_id;
      if (!venueId) {
        const venue = await send.createVenue(venueBody(values));
        if (venue.address_conflict) return { kind: "address_conflict", venue };
        venueId = venue.id;
      }
      request = { key: send.newKey(), body: activityBody(values, venueId) };
    }
    save({ ...chosen, request });
    try {
      created = await send.createDraft(request.body, request.key);
    } catch (cause) {
      if (!(cause instanceof CreateFailure && cause.uncertain)) save(chosen);
      throw cause;
    }
    server = serverDraft(created);
  }
  let current: OnServer = { ...chosen, server };
  const keep = (next: OnServer) => {
    current = next;
    save(next);
  };
  /** Goes on only with a draft whose details the host has seen. */
  const check = (now: Activity): OnServer => {
    if (now.status === "published") throw new Published(now);
    const read = afterRead(current, now, part);
    keep(read.draft);
    if (read.changed) throw new DraftChanged(read.draft.values);
    return read.draft;
  };
  const read = async () => check(await send.readActivity(current.server.id));
  // A request that is sent again can be answered with a draft from before, which was edited since. A new draft is the
  // host's own words, however the server has tidied them.
  if (created && draft.request) check(created);
  else keep(current);
  for (let tries = 1; ; tries++) {
    if (!created || tries > 1) await read();
    try {
      await bringPhoto(current, part, keep, read, send);
      return { kind: "published", activity: await send.publishDraft(current.server.id, current.server.version, values.host_plays) };
    } catch (cause) {
      if (!(cause instanceof CreateFailure)) throw cause;
      // Reading it again tells a new photo or version, with which it goes on, from other details.
      if (cause.code === STALE && tries < MOST_TRIES) continue;
      if (cause instanceof PhotoFailure || cause instanceof DraftChanged) throw cause;
      if (cause.code !== "RSVP_TIME_CONFLICT" && cause.code !== "EMAIL_NOT_VERIFIED") await read();
      throw cause;
    }
  }
}

/** Venue, address and area, without the area again when the address already ends with it. */
export function placeLine(venue: string, address: string, area: string): string {
  const repeated = area !== "" && address.toLowerCase().endsWith(area.toLowerCase());
  return [venue, address, repeated ? "" : area].filter(Boolean).join(", ");
}
