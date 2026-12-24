import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useRealtime } from "../realtime/mobile";
import { listNotifications, markAllRead, markOpened, notificationKeys } from "./api";

const PAGE = 20;

export function useNotifications(remindersOnly: boolean) {
  return useInfiniteQuery({
    queryKey: notificationKeys.list(remindersOnly),
    queryFn: ({ pageParam, signal }) => listNotifications({ limit: PAGE, cursor: pageParam, remindersOnly }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    staleTime: 15_000,
    refetchOnWindowFocus: "always",
  });
}

/**
 * How many notifications are unread, for the tab bar's dot. Mounted once, by the tab bar, so it also
 * keeps the list current while the app is open.
 */
export function useUnreadNotifications(): number {
  const client = useQueryClient();
  const { data } = useQuery({
    queryKey: notificationKeys.badge,
    queryFn: async ({ signal }) => (await listNotifications({ limit: 1 }, signal)).unread_count,
    staleTime: 15_000,
    refetchOnWindowFocus: "always",
  });
  useRealtime(({ type }) => {
    if (type === "notification.created" || type === "resumed") void client.invalidateQueries({ queryKey: notificationKeys.all });
  });
  return data ?? 0;
}

/** Both read changes; the lists show the server's answer after a refetch. */
export function useMarkRead() {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: notificationKeys.all });
  // Opening a notification goes on whether or not it could be marked read: a failure leaves the dot.
  const one = useMutation({ mutationFn: markOpened, onSuccess: refresh });
  const all = useMutation({ mutationFn: markAllRead, onSuccess: refresh });
  return { one, all };
}
