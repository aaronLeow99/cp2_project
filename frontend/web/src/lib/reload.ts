/**
 * For Retry after a download of the app's own code or text failed twice. Safari and older browsers
 * remember a failed module, so asking for it again never downloads it; after a new release the old
 * file may also be gone. Loading the page again solves both, but offline it would replace the app
 * with the browser's error page, so the server is asked first. True: the page is loading again.
 */
export async function reloadIfReachable(): Promise<boolean> {
  try {
    const { ok } = await fetch(window.location.href, { cache: "no-store" });
    if (ok) window.location.reload();
    return ok;
  } catch {
    return false;
  }
}
