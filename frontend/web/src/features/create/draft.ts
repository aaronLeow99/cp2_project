import { createValues, type CreateValues } from "@gatherx/schemas";

/** The fields of a fresh form. */
export const EMPTY_VALUES: CreateValues = {
  title: "",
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
  skill_min: 1,
  skill_max: 5,
  paid: false,
  fee: "",
  payment_note: "",
  host_plays: true,
};

/**
 * One create draft per account on this device (T-W3.01). `server` is the draft activity once
 * the API has created it: from then on the page publishes that draft instead of creating another.
 * `pending` marks a create request that got no clear answer, so the next attempt checks the
 * user's drafts first.
 */
export interface LocalDraft {
  values: CreateValues;
  server?: { id: string; version: number; slug: string };
  pending?: boolean;
}

const PREFIX = "gatherx.create.";
const key = (user: string) => `${PREFIX}${user}`;

/** The saved draft, or null when there is none or it no longer matches the form. */
export function readDraft(user: string): LocalDraft | null {
  try {
    const raw = localStorage.getItem(key(user));
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<LocalDraft>;
    // An unfinished form fails the schema, so only check that every field is there.
    if (!hasAllFields(saved.values)) return null;
    const server = saved.server;
    return {
      values: saved.values as CreateValues,
      server:
        server && typeof server.id === "string" && typeof server.version === "number"
          ? server
          : undefined,
      pending: saved.pending === true,
    };
  } catch {
    return null;
  }
}

function hasAllFields(values: unknown): boolean {
  if (typeof values !== "object" || values === null) return false;
  return Object.keys(createValues.shape).every((field) => field in values);
}

export function writeDraft(user: string, draft: LocalDraft): void {
  try {
    localStorage.setItem(key(user), JSON.stringify(draft));
  } catch {
    // Storage full or blocked: the form still works, only without a saved copy.
  }
}

export function clearDraft(user: string): void {
  try {
    localStorage.removeItem(key(user));
  } catch {
    // Nothing saved to remove.
  }
}

/** After sign-out: forget every create draft on this device, whichever account wrote it. */
export function clearAllDrafts(): void {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
    for (const name of keys) if (name?.startsWith(PREFIX)) localStorage.removeItem(name);
  } catch {
    // No storage: nothing was saved.
  }
}
