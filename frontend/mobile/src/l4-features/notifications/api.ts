import type { components } from "@gatherx/api-client";

import { AppError } from "../../lib/errors";
import { api, authorized } from "../auth/authorized";

type Schemas = components["schemas"];
export type NotificationItem = Schemas["NotificationItem"];

export const notificationKeys = {
  /** The list and the unread count together. */
  all: ["notifications"] as const,
  list: (remindersOnly: boolean) => ["notifications", "list", remindersOnly] as const,
  badge: ["notifications", "badge"] as const,
};

/** One page of the user's notifications, newest first, with the unread count of all of them. */
export async function listNotifications(
  { limit, cursor, remindersOnly = false }: { limit: number; cursor?: string; remindersOnly?: boolean },
  signal?: AbortSignal,
): Promise<Schemas["NotificationPage"]> {
  const { data } = await authorized(
    (auth) => api.GET("/api/v1/notifications", { params: { query: { limit, cursor, reminders_only: remindersOnly || undefined } }, ...auth }),
    signal,
  );
  if (!data) throw new AppError("notifications:failed");
  return data;
}

/** Marks one notification read. */
export async function markOpened(id: string): Promise<void> {
  const { response } = await authorized((auth) =>
    api.POST("/api/v1/notifications/{notification_id}/opened", { params: { path: { notification_id: id } }, ...auth }),
  );
  if (!response.ok) throw new AppError("notifications:failed");
}

/** Marks everything up to now read. */
export async function markAllRead(): Promise<void> {
  const { data } = await authorized((auth) => api.POST("/api/v1/notifications/read-all", auth));
  if (!data) throw new AppError("notifications:markAllFailed");
}
