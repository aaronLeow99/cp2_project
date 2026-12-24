import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";

import { useRealtime } from "../realtime/mobile";
import { chatKeys, listChats } from "./api";
import { hasUnreadDot } from "./timeline";

const PAGE = 30;

export function useChats() {
  return useInfiniteQuery({
    queryKey: chatKeys.list,
    queryFn: ({ pageParam, signal }) => listChats(PAGE, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    staleTime: 15_000,
    refetchOnWindowFocus: "always",
  });
}

/**
 * Whether the Chat tab shows its dot: an unmuted conversation has unread messages. Mounted once, by
 * the tab bar, so it also keeps the list current while the app is open.
 */
export function useUnreadChats(): boolean {
  const client = useQueryClient();
  const { data } = useQuery({
    queryKey: chatKeys.dot,
    queryFn: async ({ signal }) => (await listChats(50, undefined, signal)).items,
    staleTime: 30_000,
  });
  useRealtime(({ type }) => {
    if (type !== "resumed" && type !== "chat.message_created" && type !== "activity.cancelled" && type !== "activity.access_changed") return;
    void client.invalidateQueries({ queryKey: chatKeys.dot });
    void client.invalidateQueries({ queryKey: chatKeys.list });
  });
  return hasUnreadDot(data ?? [], new Date());
}
