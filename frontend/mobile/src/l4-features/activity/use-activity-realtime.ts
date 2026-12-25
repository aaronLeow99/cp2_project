import { useQueryClient } from "@tanstack/react-query";

import { activityKeys } from "../discovery/keys";
import { useRealtime } from "../realtime/mobile";

/**
 * Keeps an open activity screen current. After a cancellation or a lost seat the cached activity is
 * dropped first, so an address the viewer may no longer see is not left on screen (INV-20). A screen
 * opened from a link caches the activity under its slug, `routeId`.
 */
export function useActivityRealtime(activityId: string, routeId = activityId): void {
  const client = useQueryClient();
  useRealtime((event) => {
    if (event.type !== "resumed" && (event.activityId !== activityId || event.type.startsWith("chat."))) return;
    for (const id of new Set([activityId, routeId])) {
      const queryKey = activityKeys.detail(id);
      if (event.type === "activity.access_changed" || event.type === "activity.cancelled") void client.resetQueries({ queryKey });
      else void client.invalidateQueries({ queryKey });
    }
    void client.invalidateQueries({ queryKey: ["gear", activityId] });
    void client.invalidateQueries({ queryKey: ["rsvps"] });
    // The host's shortfall warning depends on who is coming, not only on how many.
    void client.invalidateQueries({ queryKey: ["risk", activityId] });
  });
}
