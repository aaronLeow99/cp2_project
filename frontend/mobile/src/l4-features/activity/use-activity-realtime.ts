import { useQueryClient } from "@tanstack/react-query";

import type { Activity } from "../../lib/models";
import { viewerOf } from "../../lib/viewer";
import { activityKeys } from "../discovery/keys";
import { useRealtime } from "../realtime/mobile";
import { mayHideDetails } from "../realtime/socket";
import { teamsKey } from "../teams/teams-requests";

/**
 * Keeps an open activity screen current. After a cancellation or a lost seat the cached activity is
 * dropped first, so an address the viewer may no longer see is not left on screen (INV-20). The host's
 * own cancellation only refreshes it: their page would go blank for no reason. A screen opened from a
 * link caches the activity under its slug, `routeId`.
 */
export function useActivityRealtime(activity: Activity, routeId = activity.id): void {
  const client = useQueryClient();
  const activityId = activity.id;
  const host = viewerOf(activity).role.kind === "host";
  useRealtime((event) => {
    if (event.type !== "resumed" && event.activityId !== activityId) return;
    // Confirmed teams come with a chat notice and no other event. It does not say so: it only has the message's id.
    if (event.type === "chat.message_created") void client.invalidateQueries({ queryKey: teamsKey(activityId) });
    if (event.type.startsWith("chat.")) return;
    const details = [...new Set([activityId, routeId])].map((id) => activityKeys.detail(id));
    for (const queryKey of [...details, teamsKey(activityId)]) {
      if (mayHideDetails(event.type, host)) void client.resetQueries({ queryKey });
      else void client.invalidateQueries({ queryKey });
    }
    void client.invalidateQueries({ queryKey: ["gear", activityId] });
    void client.invalidateQueries({ queryKey: ["rsvps"] });
    // For the host's Manage page: who is on the lists, and the shortfall warning, which depends on them.
    for (const list of ["roster", "attendance", "risk"]) void client.invalidateQueries({ queryKey: [list, activityId] });
  });
}
