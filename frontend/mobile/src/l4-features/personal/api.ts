// The signed-in user's own bookings and hosted activities, for the calendar, the profile and history.
import type { Activity } from "../../lib/models";
import { discoveryApi } from "../discovery/mobile";
import { listRsvps, type PersonalRsvp } from "../rsvp/api";

const PAGE = 100;
/** Details asked for at the same time. */
const BATCH = 8;

/** Every booking of the user, whatever its status. */
export async function allBookings(signal: AbortSignal): Promise<PersonalRsvp[]> {
  const bookings: PersonalRsvp[] = [];
  let cursor: string | undefined;
  do {
    const page = await listRsvps(cursor, signal, PAGE);
    bookings.push(...page.items);
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  return bookings;
}

/** The activities the user hosts between two instants, one page after another while `more` says so. */
export async function hostedActivities(range: { from_at?: string; until_at?: string }, signal: AbortSignal, more: (found: Activity[]) => boolean = () => true): Promise<Activity[]> {
  const found: Activity[] = [];
  let cursor: string | undefined;
  do {
    const page = await discoveryApi.list({ mine: true, ...range }, PAGE, cursor, signal);
    found.push(...page.items);
    cursor = page.next_cursor ?? undefined;
  } while (cursor && more(found));
  return found;
}

/** The activities with these ids that the user may still see, a few at a time while `more` says so. */
export async function activitiesById(ids: readonly string[], signal: AbortSignal, more: (found: Activity[]) => boolean = () => true): Promise<Activity[]> {
  const found: Activity[] = [];
  for (let index = 0; index < ids.length && more(found); index += BATCH) {
    const batch = await Promise.all(ids.slice(index, index + BATCH).map((id) => discoveryApi.detail(id, signal)));
    found.push(...batch.filter((activity) => activity !== null));
  }
  return found;
}
