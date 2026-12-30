/** The offers this browser tab has closed. They live in sessionStorage only: the server is not told. */
const CLOSED = "gatherx.offer-popup.closed";

export function readClosedOffers(): Set<string> {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(CLOSED) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((v) => typeof v === "string") : []);
  } catch {
    return new Set();
  }
}

export function writeClosedOffers(closed: Set<string>) {
  try {
    sessionStorage.setItem(CLOSED, JSON.stringify([...closed]));
  } catch {
    // Storage is blocked: the pop-up may show again on the next page, which is acceptable.
  }
}

/** After the account is deleted: nothing of it stays in this tab. */
export function clearClosedOffers() {
  try {
    sessionStorage.removeItem(CLOSED);
  } catch {
    // Nothing stored.
  }
}
