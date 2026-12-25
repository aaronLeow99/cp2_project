// Pure rules of the notification list and the offer pop-up (A1.06), after the web's
// features/notifications. No React Native APIs, so tests/mobile/notifications.test.mjs can load it.
import type { TranslationKey } from "../../lib/errors";

const KINDS = [
  "rsvp_confirmed",
  "rsvp_offer",
  "rsvp_changed",
  "venue_changed",
  "rsvp_removed",
  "activity_cancelled",
  "rsvp_expired",
  "t24_standard",
  "t2_standard",
  "user_reminder",
  "verify_reminder",
  "verify_last_call",
] as const;
export type KnownKind = (typeof KINDS)[number] | "other";

/** A kind this version of the app does not know gets the general line instead of a blank row. */
export function knownKind(kind: string): KnownKind {
  return KINDS.find((known) => known === kind) ?? "other";
}

/** Whether it asks the host, after the end, to confirm who came (ADR 0011). */
export const asksAttendance = (kind: KnownKind): boolean => kind === "verify_reminder" || kind === "verify_last_call";

const OFF_PAGE: Partial<Record<TranslationKey, TranslationKey>> = {
  "errors:rsvp.retryChanged": "errors:rsvp.retryChangedOffPage",
  "errors:rsvp.checkPlace": "errors:rsvp.checkPlaceOffPage",
};

/** Away from the activity's screen there is no place to check "on this page": say where to look. */
export const offPage = (key: TranslationKey): TranslationKey => OFF_PAGE[key] ?? key;

type Offer = { id: string; version: number; activity_id: string; status: string; offer_expires_at: string | null };

/** A new offer has a new version, so closing one does not hide the next, even for the same activity. */
export const offerKey = ({ id, version }: Pick<Offer, "id" | "version">): string => `${id}:${version}`;

/** The offers that are still open to the user and that they have not closed. */
export function openOffers<T extends Offer>(rsvps: readonly T[], now: number, closed: ReadonlySet<string>): T[] {
  return rsvps.filter(
    (rsvp) =>
      rsvp.status === "offered" && rsvp.offer_expires_at !== null && Date.parse(rsvp.offer_expires_at) > now && !closed.has(offerKey(rsvp)),
  );
}

/** The id or public slug of the activity whose own screen is showing: its bar already has the offer. */
export function activityOnScreen(pathname: string): string | null {
  return /^\/activities\/([^/]+)$/.exec(pathname)?.[1] ?? null;
}

export type InboxTab = "all" | "unread" | "reminders";

/**
 * The empty state of a tab, or null when there is something to show. "Unread" filters the pages
 * already loaded, so it is empty only when nothing is unread or there are no older pages to look in.
 */
export function emptyState(tab: InboxTab, loaded: number, shown: number, unread: number, older: boolean): InboxTab | null {
  if (shown > 0) return null;
  if (tab === "reminders") return "reminders";
  if (tab === "unread" && loaded > 0) return unread > 0 && older ? null : "unread";
  return "all";
}
