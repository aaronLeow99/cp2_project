// Where an activity screen was opened from, for offline RQ1 join attribution (ADR 0014), after the
// web's features/rsvp/attribution.ts. The app carries it as route parameters inside the app; it is
// sent only with a join, never logged and never part of a shared link.
import type { components } from "@gatherx/api-client";

export type JoinSource = components["schemas"]["JoinSource"];
export type JoinAttribution = { source: JoinSource; impressionId?: string | null };
export type OpenedFrom = { source: JoinSource; impressionId?: string };

const SOURCES: readonly JoinSource[] = ["for_you", "explore", "search", "share_link", "other"];

/** The parameters a card link carries. */
export function openedFrom(source: JoinSource, impressionId?: string | null): OpenedFrom {
  return impressionId ? { source, impressionId } : { source };
}

/** A screen opened any other way counts as `other`; an impression id is kept only with For You. */
export function attributionFrom(state: unknown): JoinAttribution {
  if (typeof state !== "object" || state === null) return { source: "other" };
  const { source, impressionId } = state as Record<string, unknown>;
  if (typeof source !== "string" || !SOURCES.includes(source as JoinSource)) return { source: "other" };
  const id = source === "for_you" && typeof impressionId === "string" ? impressionId : null;
  return { source: source as JoinSource, impressionId: id };
}
