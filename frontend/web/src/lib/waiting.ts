/** Show nothing for a wait shorter than this (ui-spec 3.8, `spinner.delay`). */
export const WAIT_DELAY = 300;
/** After this a waiting area says so and offers "Try again" (`wait.slow`). */
export const WAIT_SLOW = 10_000;
/** One wait that starts this soon after another ended is the same wait to the person looking. */
const SAME_WAIT = 100;

let last = { since: 0, until: -Infinity };

/**
 * When the wait that is starting now began, in `performance.now()` time. Opening a page waits for
 * its text, its code and its data in turn: without this each would show nothing for 300 ms again.
 */
export function startWait(): number {
  const now = performance.now();
  return now - last.until < SAME_WAIT ? last.since : now;
}

export function endWait(since: number): void {
  last = { since, until: performance.now() };
}
