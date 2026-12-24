// The Create form's saved copy, after the web's features/create/draft.ts: one draft, for one account.
// `lib/draft-file.ts` stores the text; this file knows its shape.
import type { components } from "@gatherx/api-client";

import { createValues, gearInputs, type CreateValues } from "../../lib/schemas";

/** The fields of a fresh form. */
export const EMPTY_VALUES: CreateValues = {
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

export interface LocalDraft {
  values: CreateValues;
  /** A create request that got no clear answer; a retry sends the same key and body. */
  request?: { key: string; body: components["schemas"]["ActivityCreate"] };
  /** The draft activity once the server has it: from then on it is published, not made again. */
  server?: { id: string; version: number };
}

export const serializeDraft = (user: string, draft: LocalDraft): string => JSON.stringify({ user, ...draft });

/** The saved draft, or null when there is none, it is another account's, or it no longer fits the form. */
export function parseDraft(text: string | null, user: string): LocalDraft | null {
  if (text === null) return null;
  try {
    const saved = JSON.parse(text) as Partial<LocalDraft> & { user?: string };
    const values = saved.values;
    if (saved.user !== user || typeof values !== "object" || values === null) return null;
    // An unfinished form fails the schema, so only check that every field is there.
    const optional = ["visibility", "gear_items"];
    if (!Object.keys(createValues.shape).every((field) => optional.includes(field) || field in values)) return null;
    const { request, server } = saved;
    return {
      values: {
        ...values,
        gear_items: gearInputs.safeParse(values.gear_items).data ?? [],
        visibility: createValues.shape.visibility.safeParse(values.visibility).data ?? "public",
      },
      ...(typeof request?.key === "string" && request.body ? { request } : {}),
      ...(typeof server?.id === "string" && typeof server.version === "number" ? { server } : {}),
    };
  } catch {
    return null;
  }
}
