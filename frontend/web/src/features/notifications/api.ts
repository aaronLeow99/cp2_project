import { useInfiniteQuery, type QueryClient } from "@tanstack/react-query";
import { api, browserMutation, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";
import { useSession } from "../auth/api";
import { isCurrentAccount, privateKey } from "../auth/session-cache";

export type NotificationItem = Schemas["NotificationItem"];
export type NotificationPage = Schemas["NotificationPage"];

export const notificationKeys = {
  /** Every cached notification query of the account: the list and the bell's count. */
  all: ["notifications"] as const,
  list: ["notifications", "list"] as const,
  badge: ["notifications", "badge"] as const,
};

/** One page of the viewer's in-app notifications, newest first, with the unread count. */
export async function listNotifications(
  limit: number,
  cursor?: string,
  remindersOnly = false,
): Promise<NotificationPage> {
  const { data } = await api.GET("/api/v1/notifications", {
    params: { query: { limit, cursor, reminders_only: remindersOnly || undefined } },
  });
  if (!data) throw new AppError("notifications:failed");
  return data;
}

export function useNotifications(remindersOnly = false) {
  const account = useSession().data?.id;
  return useInfiniteQuery({
    queryKey: privateKey(account, ...notificationKeys.list, remindersOnly),
    queryFn: ({ pageParam }) => listNotifications(20, pageParam, remindersOnly),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    enabled: Boolean(account),
    staleTime: 15_000,
    // A second browser may have read or received something since this page was last looked at.
    refetchOnWindowFocus: "always",
  });
}

/** Reads the list and the bell again (after a change here, or when the server says there is one). */
export function refreshNotifications(client: QueryClient, account: string | undefined) {
  return client.invalidateQueries({ queryKey: privateKey(account, ...notificationKeys.all) });
}

/** Marks one notification read. Resolves false when the server did not accept it. */
export async function openNotification(
  client: QueryClient,
  account: string,
  id: string,
): Promise<boolean> {
  try {
    const { response } = await browserMutation((headers) => {
      if (!isCurrentAccount(client, account)) throw new AppError("notifications:failed");
      return api.POST("/api/v1/notifications/{notification_id}/opened", {
        headers,
        params: { path: { notification_id: id } },
      });
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** Marks everything up to now read; the answer is the count still unread. */
export async function readAllNotifications(client: QueryClient, account: string): Promise<number> {
  const { data } = await browserMutation((headers) => {
    if (!isCurrentAccount(client, account)) throw new AppError("notifications:markAllFailed");
    return api.POST("/api/v1/notifications/read-all", { headers });
  });
  if (!data) throw new AppError("notifications:markAllFailed");
  return data.unread_count;
}
