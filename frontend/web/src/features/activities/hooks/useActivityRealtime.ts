import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { isCurrentAccount, privateKey } from "../../auth/session-cache";
import { invitePreviewKey } from "../../invites/api";
import { activityKeys } from "../api";

export function useActivityRealtime(
  account: string | undefined,
  reference: string,
  activityId: string | undefined,
  enabled: boolean,
) {
  const client = useQueryClient();
  useEffect(() => {
    if (!enabled || !account || !activityId) return;
    let disposed = false;
    let unsubscribe: (() => void) | undefined;
    void import("../../realtime/socket").then(({ subscribeRealtime }) => {
      if (disposed || !isCurrentAccount(client, account)) return;
      unsubscribe = subscribeRealtime(client, account, (event) => {
        if (!isCurrentAccount(client, account)) return;
        if (event.type !== "resumed" && event.activityId !== activityId) return;
        const teams = { queryKey: privateKey(account, "teams", activityId) };
        if (event.type === "chat.message_created") {
          // Confirmed teams come with a chat notice and no other event. It does not say so: the
          // event has only the message's id.
          void client.invalidateQueries(teams);
          return;
        }
        const queryKey = privateKey(account, ...activityKeys.detail(reference));
        if (event.type === "activity.access_changed" || event.type === "activity.cancelled") {
          void client.resetQueries({ queryKey });
          void client.resetQueries(teams);
          void client.resetQueries({ queryKey: invitePreviewKey(account, reference) });
        } else {
          void client.invalidateQueries({ queryKey });
          void client.invalidateQueries(teams);
        }
        void client.invalidateQueries({ queryKey: privateKey(account, "rsvps") });
        void client.invalidateQueries({ queryKey: privateKey(account, "roster", activityId) });
        // The host's shortfall warning depends on who is coming, not only on how many.
        void client.invalidateQueries({ queryKey: privateKey(account, "risk", activityId) });
      });
    });
    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, [account, activityId, client, enabled, reference]);
}
