import { useEffect, useReducer } from "react";

/** Renders again when the activity starts and when it ends, so its state never stays behind. */
export function useActivityBoundaries(startsAt?: string, endsAt?: string): void {
  const [, refreshPhase] = useReducer((tick: number) => tick + 1, 0);
  useEffect(() => {
    if (!startsAt || !endsAt) return;
    const boundaries = [Date.parse(startsAt), Date.parse(endsAt)];
    let timer: number | undefined;
    function scheduleBoundary() {
      const now = Date.now();
      const next = boundaries.find((value) => value > now);
      if (next === undefined) return;
      // A distant activity may be beyond the browser's maximum timer delay.
      timer = window.setTimeout(
        () => {
          refreshPhase();
          scheduleBoundary();
        },
        Math.min(next - now, 2_147_483_647),
      );
    }
    scheduleBoundary();
    return () => window.clearTimeout(timer);
  }, [startsAt, endsAt]);
}
