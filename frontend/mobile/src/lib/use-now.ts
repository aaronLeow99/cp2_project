// The current time as state, so a render never reads the clock directly (react-hooks/purity).
import { useEffect, useState } from "react";

/** Date.now(), refreshed every `intervalMs` while the component is mounted. */
export function useNow(intervalMs = 15_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
