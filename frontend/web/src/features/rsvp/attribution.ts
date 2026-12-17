import type { JoinAttribution, JoinSource } from "./api";

/**
 * Where an activity page was opened from, for offline RQ1 join attribution (ADR 0014, T-W3.02).
 * It travels as react-router history state: it survives a reload and never appears in the URL,
 * so a shared link carries no impression ID. It is sent only with a join, never logged.
 */
export interface OpenedFrom {
  source: JoinSource;
  impressionId?: string;
}

const SOURCES: readonly JoinSource[] = ["for_you", "explore", "search", "share_link", "other"];

/** The history state a card link carries. */
export function openedFrom(source: JoinSource, impressionId?: string | null): OpenedFrom {
  return impressionId ? { source, impressionId } : { source };
}

/**
 * The attribution for a join from the page's history state. A page opened any other way (typed,
 * bookmarked, shared, or a state this app did not write) counts as `other`; an impression ID is
 * kept only with the For You source that served it.
 */
export function attributionFrom(state: unknown): JoinAttribution {
  if (typeof state !== "object" || state === null) return { source: "other" };
  const { source, impressionId } = state as Record<string, unknown>;
  if (typeof source !== "string" || !SOURCES.includes(source as JoinSource))
    return { source: "other" };
  const id = source === "for_you" && typeof impressionId === "string" ? impressionId : null;
  return { source: source as JoinSource, impressionId: id };
}
