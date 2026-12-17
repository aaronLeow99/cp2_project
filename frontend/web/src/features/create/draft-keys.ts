/**
 * Where create drafts live on the device. Kept apart from draft.ts, which imports the form
 * schemas (zod): sign-out clears drafts from the app shell, and must not pull zod into the first
 * screen's bundle.
 */
export const DRAFT_PREFIX = "gatherx.create.";

/** After sign-out: forget every create draft on this device, whichever account wrote it. */
export function clearAllDrafts(): void {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
    for (const name of keys) if (name?.startsWith(DRAFT_PREFIX)) localStorage.removeItem(name);
  } catch {
    // No storage: nothing was saved.
  }
}
