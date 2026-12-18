import type { QueryClient } from "@tanstack/react-query";
import { api, browserMutation, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";
import { isCurrentAccount } from "../auth/session-cache";

export async function sendChatMessage(
  queryClient: QueryClient,
  account: string,
  activity_id: string,
  body: Schemas["SendMessage"],
) {
  const { data, response } = await browserMutation((headers) => {
    if (!isCurrentAccount(queryClient, account)) throw new AppError("errors:chat.sendFailed");
    return api.POST("/api/v1/activities/{activity_id}/messages", {
      headers,
      params: { path: { activity_id } },
      body,
    });
  });
  if (response.status === 429) throw new AppError("errors:chat.rateLimited");
  if (!data) throw new AppError("errors:chat.sendFailed");
  return data;
}
