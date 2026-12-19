import { QueryObserver, type QueryClient } from "@tanstack/react-query";
import { privateKey } from "../auth/session-cache";
import { listNotifications, notificationKeys, refreshNotifications } from "./api";

/**
 * Keeps the bell's unread count current (T-W5.02). It asks for the count once (the shell calls this
 * after the first screen has rendered, through a dynamic import), then reads again when the
 * window regains focus, when the socket reconnects (anything missed while it was down comes back
 * with the list) and on `notification.created`. A new notification also refreshes the list page if
 * it is open. Returns what stops it.
 */
export function watchNotifications(
  client: QueryClient,
  account: string,
  onChange: (unread: number) => void,
): () => void {
  const observer = new QueryObserver(client, {
    queryKey: privateKey(account, ...notificationKeys.badge),
    // One row is enough: the page carries the count of everything unread.
    queryFn: () => listNotifications(1),
    staleTime: 15_000,
    refetchOnWindowFocus: "always",
  });
  const stopObserving = observer.subscribe((result) => {
    onChange(result.data?.unread_count ?? 0);
  });
  let disposed = false;
  let stopSocket: (() => void) | undefined;
  void import("../realtime/socket").then(({ subscribeRealtime }) => {
    if (disposed) return;
    stopSocket = subscribeRealtime(client, account, (event) => {
      if (event.type === "notification.created" || event.type === "resumed") {
        void refreshNotifications(client, account);
      }
    });
  });
  return () => {
    disposed = true;
    stopSocket?.();
    stopObserving();
  };
}
