import { QueryObserver, type QueryClient } from "@tanstack/react-query";
import { privateKey } from "../auth/session-cache";
import { chatKeys, listChats } from "./api";
import { hasUnreadDot } from "./timeline";

/**
 * Keeps the nav's "new messages" dot current (T-W4.04). It requests the first page of chats once
 * (the shell calls this after the first screen has rendered, through a dynamic import), then
 * refetches on `chat.message_created`, on a reconnect and when a room marks itself read. A muted
 * chat does not count. Returns what stops it.
 */
export function watchUnread(
  client: QueryClient,
  account: string,
  onChange: (dot: boolean) => void,
): () => void {
  const observer = new QueryObserver(client, {
    queryKey: privateKey(account, ...chatKeys.dot),
    queryFn: () => listChats(50),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
  const stopObserving = observer.subscribe((result) => {
    onChange(hasUnreadDot(result.data?.items ?? [], new Date()));
  });
  let disposed = false;
  let stopSocket: (() => void) | undefined;
  void import("../realtime/socket").then(({ subscribeRealtime }) => {
    if (disposed) return;
    stopSocket = subscribeRealtime(client, account, (event) => {
      if (event.type === "chat.message_created" || event.type === "resumed") {
        void observer.refetch();
      }
    });
  });
  return () => {
    disposed = true;
    stopSocket?.();
    stopObserving();
  };
}
