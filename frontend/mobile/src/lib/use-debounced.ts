import { useEffect, useState } from "react";

/** `value`, once it has stayed the same for a short pause: what a search box asks the server for. */
export function useDebounced(value: string, pause = 250): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), pause);
    return () => clearTimeout(timer);
  }, [value, pause]);
  return settled;
}
