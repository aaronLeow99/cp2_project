import { useCallback, useEffect, useRef } from "react";
import { useLocation, useSearchParams } from "react-router";
import { keepOverlays } from "../../../lib/overlay-history";

/**
 * The address' parameters, and a way to change them in place. `setSearchParams` starts from the
 * address of the last render, so of two quick choices the second would undo the first; here each
 * change starts from the one before it, also when that has not been drawn yet.
 */
export function useUrlParams(): [
  URLSearchParams,
  (change: (next: URLSearchParams) => void) => void,
] {
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  /** Changes that were sent and not drawn yet, oldest first. */
  const sent = useRef<string[]>([]);
  useEffect(() => {
    // The drawn address answers its own change and those before it. One that was not sent from here
    // (Back, a link) replaces them all.
    const index = sent.current.lastIndexOf(params.toString());
    sent.current = index < 0 ? [] : sent.current.slice(index + 1);
  }, [params]);
  const update = useCallback(
    (change: (next: URLSearchParams) => void) => {
      const next = new URLSearchParams(sent.current.at(-1) ?? params);
      change(next);
      sent.current.push(next.toString());
      setParams(next, { replace: true, state: keepOverlays(state) });
    },
    [params, setParams, state],
  );
  return [params, update];
}
