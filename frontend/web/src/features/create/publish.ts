import { activityTimes, feeMinorUnits, type WebFormValues } from "../../lib/schemas";
import type { Schemas } from "../../lib/api";
import {
  createDraft,
  CreateFailure,
  DraftChanged,
  createVenue,
  publishDraft,
  readActivity,
  type Activity,
  type SavedVenue,
} from "./api";
import { shownValues, toInstant } from "./details";
import type { LocalDraft } from "./draft";
import { bringPhoto, serverDraft, TRIES, type OnServer, type PhotoOptions } from "./photo-step";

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

/**
 * Persist the exact request before sending it. A retry can outlive this page or tab. The photo goes
 * to the draft before that is published (photo-step.ts). `draft.values` are what the host has just
 * seen and agreed to: a draft on the server that says something else is kept with the server's
 * values and is not published (DraftChanged).
 */
export async function createAndPublish(
  draft: LocalDraft,
  save: (draft: LocalDraft) => void,
  options: PhotoOptions = {},
): Promise<PublishOutcome> {
  const { values } = draft;
  let { server, request } = draft;
  /** What every saved step keeps besides its own part. */
  const kept: LocalDraft = { values, ...(draft.photo ? { photo: draft.photo } : {}) };
  if (server && draft.published) {
    return { kind: "published", activity: await readActivity(server.id) };
  }
  const again = Boolean(server);
  if (!server) {
    if (draft.pending && !request) return { kind: "unresolved" };
    const replayed = Boolean(request);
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
    save({ ...kept, request, pending: true });
    let created: Activity;
    try {
      created = await createDraft(request.body, request.key);
    } catch (cause) {
      if (!(cause instanceof CreateFailure && cause.uncertain)) save(kept);
      throw cause;
    }
    server = serverDraft(created);
    if (created.status === "published") {
      save({ values, server, published: true });
      return { kind: "published", activity: created };
    }
    // A repeated request is answered with the draft as it is now: it can have been edited since.
    const seen = replayed ? shownValues(values, created) : values;
    save({ ...kept, values: seen, server });
    if (seen !== values) throw new DraftChanged();
  }
  return publish({ ...kept, server }, save, options, again);
}

async function publish(
  draft: OnServer,
  save: (draft: LocalDraft) => void,
  options: PhotoOptions,
  again: boolean,
): Promise<PublishOutcome> {
  const { values } = draft;
  const { id, unsure } = draft.server;
  const done = (activity: Activity, server = serverDraft(activity)): PublishOutcome => {
    save({ values, server, published: true });
    return { kind: "published", activity };
  };
  let current = draft;
  for (let tries = 1; ; tries += 1) {
    const ready = await bringPhoto(current, save, options, again && tries === 1);
    if (ready.published) return done(ready.published);
    current = ready.draft;
    try {
      const activity = await publishDraft(id, current.server.version, values.host_plays);
      return done(activity, current.server);
    } catch (cause) {
      const settled =
        cause instanceof CreateFailure &&
        cause.code !== "RSVP_TIME_CONFLICT" &&
        cause.code !== "EMAIL_NOT_VERIFIED";
      if (!settled) throw cause;
      const now = await readActivity(id);
      if (now.status === "published") return done(now);
      // An earlier photo can have arrived later than expected, in the place of the one just saved.
      const { photo } = options;
      const overtaken =
        photo && unsure && unsure.photo !== photo.id && now.cover_url !== current.server.cover;
      current = {
        ...current,
        values: shownValues(values, now),
        ...(overtaken ? { photo: "chosen" } : {}),
        server: serverDraft(now, current.server.unsure),
      };
      save(current);
      if (current.values !== values) throw new DraftChanged();
      // Otherwise only the photo or the version is another one, and that is no question for the host.
      if (cause.code !== "STALE_ACTIVITY_VERSION" || tries === TRIES) throw cause;
    }
  }
}

/** Venue, address and area, without the area again when the address already ends with it. */
export function placeLine(venue: string, address: string, area: string): string {
  const repeated = area !== "" && address.toLowerCase().endsWith(area.toLowerCase());
  return [venue, address, repeated ? "" : area].filter(Boolean).join(", ");
}
