import { webFormValues, createValues, gearInputs, type WebFormValues } from "../../lib/schemas";
import type { Schemas } from "../../lib/api";
import { DRAFT_PREFIX } from "./draft-keys";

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
export const usualMinimum = (spots: number) =>
  Math.min(EMPTY_VALUES.min_players, Number.isFinite(spots) ? Math.max(1, spots) : Infinity);

/**
 * One create draft per account on this device (T-W3.01). `server` is the draft activity once
 * the API has created it: from then on the page publishes that draft instead of creating another.
 * An unanswered create preserves its original key and request body for replay.
 * `ownMinimum` means the host typed the minimum, so a new number of spots leaves it alone.
 */
export interface LocalDraft {
  values: WebFormValues;
  draftId?: string;
  server?: ServerDraft;
  pending?: boolean;
  request?: { key: string; body: Schemas["ActivityCreate"] };
  published?: boolean;
  ownMinimum?: boolean;
  /**
   * `chosen`: the host chose a photo that is not known to be on the server. The photo itself is only
   * on the open page. `removed`: the activity is to have none, whatever the server has.
   */
  photo?: "chosen" | "removed";
}

export type ServerDraft = {
  id: string;
  version: number;
  slug: string;
  /** The address of the photo it has. */
  cover?: string;
  /** A photo that was sent without an answer. The server can still save it until this moment. */
  unsure?: { photo: string; until: number };
};

const key = (user: string) => `${DRAFT_PREFIX}${user}`;

/** The saved draft, or null when there is none or it no longer matches the form. */
export function readDraft(user: string): LocalDraft | null {
  try {
    const raw = localStorage.getItem(key(user));
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<LocalDraft>;
    // An unfinished form fails the schema, so only check that every field is there.
    if (!hasAllFields(saved.values)) return null;
    const { server, values, photo } = saved;
    const ownMinimum =
      saved.ownMinimum === true || values.min_players !== usualMinimum(values.max_players);
    return {
      values: {
        ...values,
        // A draft from before these fields were there.
        meeting_point: typeof values.meeting_point === "string" ? values.meeting_point : "",
        tags: webFormValues.shape.tags.safeParse(values.tags).data ?? [],
        teams_enabled: values.teams_enabled === true,
        gear_items: gearInputs.safeParse(values.gear_items).data ?? [],
        visibility: createValues.shape.visibility.safeParse(values.visibility).data ?? "public",
      },
      server:
        server && typeof server.id === "string" && typeof server.version === "number"
          ? {
              id: server.id,
              version: server.version,
              slug: server.slug,
              ...(typeof server.cover === "string" ? { cover: server.cover } : {}),
              ...(typeof server.unsure?.photo === "string" &&
              typeof server.unsure.until === "number"
                ? { unsure: server.unsure }
                : {}),
            }
          : undefined,
      pending: saved.pending === true,
      ...(ownMinimum ? { ownMinimum } : {}),
      ...(photo === "chosen" || photo === "removed" ? { photo } : {}),
      ...(typeof saved.draftId === "string" ? { draftId: saved.draftId } : {}),
      ...(typeof saved.request?.key === "string" && saved.request.body
        ? { request: saved.request }
        : {}),
    };
  } catch {
    return null;
  }
}

function hasAllFields(values: unknown): values is WebFormValues {
  if (typeof values !== "object" || values === null) return false;
  return Object.keys(createValues.shape).every(
    (field) => field === "visibility" || field === "gear_items" || field in values,
  );
}

const completedKey = (user: string) => `${DRAFT_PREFIX}published.${user}`;

export function readPublishedDraft(user: string, draftId: string): ServerDraft | undefined {
  try {
    const raw = localStorage.getItem(completedKey(user));
    if (!raw) return undefined;
    const saved = JSON.parse(raw) as { draftId?: string; server?: ServerDraft };
    return saved.draftId === draftId && typeof saved.server?.id === "string"
      ? saved.server
      : undefined;
  } catch {
    return undefined;
  }
}

/** Retain only the last completed draft's identity for a second tab waiting to submit it. */
export function finishDraft(user: string, draftId: string, server: ServerDraft) {
  try {
    localStorage.setItem(completedKey(user), JSON.stringify({ draftId, server }));
  } catch {
    // A locally blocked store cannot share the result between tabs.
  }
  if (readDraft(user)?.draftId === draftId) clearDraft(user);
}

/** Serialize submissions of the same account's local draft across tabs. */
export function withDraftLock<T>(user: string, submit: () => Promise<T>): Promise<T> {
  return navigator.locks ? navigator.locks.request(key(user), submit) : submit();
}

/** Saves the draft on the device; false when the storage is full or blocked. */
export function writeDraft(user: string, draft: LocalDraft): boolean {
  try {
    localStorage.setItem(key(user), JSON.stringify(draft));
    return true;
  } catch {
    // The form still works, only without a saved copy.
    return false;
  }
}

export function clearDraft(user: string): void {
  try {
    localStorage.removeItem(key(user));
  } catch {
    // Nothing saved to remove.
  }
}
