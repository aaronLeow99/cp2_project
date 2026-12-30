import { useCallback, useEffect, useRef } from "react";

/**
 * For Retry after a download of the app's own code or text failed twice. Safari and older browsers
 * remember a failed module, so asking for it again never downloads it; after a new release the old
 * file may also be gone. Loading the page again solves both, but offline it would replace the app
 * with the browser's error page, so the server is asked first. True: the page is loading again.
 *
 * The answer can come after the person went to another page. That page is left alone: nothing
 * reloads once `signal` is aborted or the address has changed.
 */
export async function reloadIfReachable(signal?: AbortSignal): Promise<boolean> {
  const address = window.location.href;
  try {
    const { ok } = await fetch(address, { cache: "no-store", signal });
    if (!ok || signal?.aborted || window.location.href !== address) return false;
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

/** `reloadIfReachable` for one place on the screen: once that place is gone, nothing reloads. */
export function useReload(): () => Promise<boolean> {
  const place = useRef<AbortController>(null);
  useEffect(() => {
    const controller = new AbortController();
    place.current = controller;
    return () => controller.abort();
  }, []);
  return useCallback(() => reloadIfReachable(place.current?.signal), []);
}
