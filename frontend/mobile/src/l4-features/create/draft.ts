// The Create form's saved copy, after the web's features/create/draft.ts: one draft, for one account.
// `lib/draft-file.ts` stores the text; this file knows its shape.
import type { components } from "@gatherx/api-client";
import { toLocalInput } from "@gatherx/i18n/time";

import type { Activity } from "../../lib/models";
import { createValues, gearInputs, webFormValues, type WebFormValues } from "../../lib/schemas";

/** The fields of a fresh form. */
export const EMPTY_VALUES: WebFormValues = {
  title: "",
  visibility: "public",
  category_id: "",
  description: "",
  date: "",
  start: "",
  end: "",
  area_id: "",
  venue: "",
  address: "",
  venue_id: "",
  meeting_point: "",
  tags: [],
  teams_enabled: false,
  max_players: 10,
  min_players: 8,
  waitlist: 10,
  level: "all_levels",
  paid: false,
  fee: "",
  payment_note: "",
  host_plays: true,
  gear_items: [],
};

/** The minimum a form starts with: 8 players, or all of a smaller group. */
export const usualMinimum = (spots: number): number =>
  Math.min(EMPTY_VALUES.min_players, Number.isFinite(spots) ? Math.max(1, spots) : Infinity);

/** The draft activity on the server, as it was last read. */
export interface ServerDraft {
  id: string;
  version: number;
  /** The address of the photo it has. */
  cover?: string;
  /** Photos that were sent without an answer, by their file: one of them may have arrived. */
  unsure?: string[];
  /** Until then (ms) the server can still save one of them. */
  until?: number;
}

export interface LocalDraft {
  values: WebFormValues;
  /** The host typed the minimum, so a new number of spots leaves it alone. */
  ownMinimum?: boolean;
  /** A create request that got no clear answer; a retry sends the same key and body. */
  request?: { key: string; body: components["schemas"]["ActivityCreate"] };
  /** The draft activity once the server has it: from then on it is published, not made again. */
  server?: ServerDraft;
  /**
   * `chosen`: the host chose a photo that is not known to be on the server. Its file is not kept when the app closes,
   * so the page then asks for it again. `removed`: the host wants none, also when the server has one.
   */
  photo?: "chosen" | "removed";
}

/** The photos in `waiting` stay when the activity was read and it is still not clear whether one of them arrived. */
export const serverDraft = (activity: Pick<Activity, "id" | "version" | "cover_url">, { unsure = [], until }: Pick<ServerDraft, "unsure" | "until"> = {}): ServerDraft => ({
  id: activity.id,
  version: activity.version,
  ...(activity.cover_url ? { cover: activity.cover_url } : {}),
  ...(unsure.length ? { unsure: [...unsure], ...(until ? { until } : {}) } : {}),
});

/** An activity on the server as the form shows it. The host's own seat and the gear are not in it. */
export function valuesFor(activity: Activity): WebFormValues {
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
    teams_enabled: activity.teams_enabled === true,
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

export const serializeDraft = (user: string, draft: LocalDraft): string => JSON.stringify({ user, ...draft });

/** The saved draft, or null when there is none, it is another account's, or it no longer fits the form. */
export function parseDraft(text: string | null, user: string): LocalDraft | null {
  if (text === null) return null;
  try {
    const saved = JSON.parse(text) as Partial<LocalDraft> & { user?: string };
    const values = saved.values;
    if (saved.user !== user || typeof values !== "object" || values === null) return null;
    // An unfinished form fails the schema, so only check that every field is there. The newer fields
    // are not asked for: a draft from before them opens with them empty.
    const optional = ["visibility", "gear_items"];
    if (!Object.keys(createValues.shape).every((field) => optional.includes(field) || field in values)) return null;
    const { request, server, photo } = saved;
    const unsure = Array.isArray(server?.unsure) ? server.unsure.filter((uri) => typeof uri === "string") : [];
    const until = typeof server?.until === "number" ? server.until : undefined;
    const ownMinimum = saved.ownMinimum === true || values.min_players !== usualMinimum(values.max_players);
    return {
      values: {
        ...values,
        meeting_point: typeof values.meeting_point === "string" ? values.meeting_point : "",
        tags: webFormValues.shape.tags.safeParse(values.tags).data ?? [],
        teams_enabled: values.teams_enabled === true,
        gear_items: gearInputs.safeParse(values.gear_items).data ?? [],
        visibility: createValues.shape.visibility.safeParse(values.visibility).data ?? "public",
      },
      ...(ownMinimum ? { ownMinimum } : {}),
      ...(typeof request?.key === "string" && request.body ? { request } : {}),
      ...(typeof server?.id === "string" && typeof server.version === "number"
        ? { server: serverDraft({ id: server.id, version: server.version, cover_url: typeof server.cover === "string" ? server.cover : null }, { unsure, until }) }
        : {}),
      ...(photo === "chosen" || photo === "removed" ? { photo } : {}),
    };
  } catch {
    return null;
  }
}
