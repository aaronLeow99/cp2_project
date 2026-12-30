// What the time allows the host, after the web's ManagePage. The server checks it again.
import type { Activity } from "../../lib/models";

const DAY = 86_400_000;

export function hostWindow(activity: Pick<Activity, "status" | "starts_at" | "ends_at" | "teams_enabled">, now: number) {
  const published = activity.status === "published";
  const start = Date.parse(activity.starts_at);
  const started = published && now >= start;
  const beforeStart = published && !started;
  const canEdit = activity.status === "draft" || beforeStart;
  return {
    started,
    beforeStart,
    canEdit,
    /** The Teams tab (ADR 0030): also after the end, to read them. */
    hasTeams: activity.teams_enabled === true && (published || activity.status === "completed"),
    /** The last 24 hours before the start: only then can the server warn of too few people (ADR 0029). */
    mayFallShort: beforeStart && now >= start - DAY,
    /** Until a day after the end, for an activity that did not take place. */
    canCancel: canEdit || (published && now < Date.parse(activity.ends_at) + DAY),
  };
}
