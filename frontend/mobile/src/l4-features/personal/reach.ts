/** How long ago an activity may have started and still be on: a booking does not say when it ends. */
const LONGEST_MS = 31 * 86_400_000;

/** False for a booking too old to reach `instant`, so a long history is not read one by one. */
export const mayReach = (rsvp: { activity_starts_at: string }, instant: number): boolean => Date.parse(rsvp.activity_starts_at) > instant - LONGEST_MS;
