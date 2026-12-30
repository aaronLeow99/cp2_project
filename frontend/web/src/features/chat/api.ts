import { useInfiniteQuery, type QueryClient } from "@tanstack/react-query";
import { api, browserMutation, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";
import type { TranslationKey } from "../../lib/i18n";
import { useSession } from "../auth/api";
import { isCurrentAccount, privateKey } from "../auth/session-cache";

export type ChatSummary = Schemas["ChatSummary"];
export type ChatMessage = Schemas["Message"];
export type MessagePage = Schemas["MessagePage"];
export type ChatPoll = Schemas["Poll"];

export const chatKeys = {
  /** Every cached chat query of the account: the list, the dot and the rooms. */
  all: ["chats"] as const,
  list: ["chats", "list"] as const,
  dot: ["chats", "dot"] as const,
  room: (activityId: string) => ["chats", "room", activityId] as const,
};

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

/** One page of the viewer's chats, most recent activity first. */
export async function listChats(limit: number, cursor?: string): Promise<Schemas["ChatPage"]> {
  const { data } = await api.GET("/api/v1/chats", { params: { query: { limit, cursor } } });
  if (!data) throw new AppError("chat:list.failed");
  return data;
}

export function useChats(enabled = true) {
  const account = useSession().data?.id;
  return useInfiniteQuery({
    queryKey: privateKey(account, ...chatKeys.list),
    queryFn: ({ pageParam }) => listChats(30, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    enabled: enabled && Boolean(account),
    staleTime: 15_000,
    refetchOnWindowFocus: "always",
  });
}

/**
 * One page of a room's history. Without a cursor: the newest messages, oldest first. `before`
 * pages back in time, `after` forward from a message the client already has.
 */
export async function getMessages(
  activityId: string,
  query: { limit: number; before?: string; after?: string },
): Promise<MessagePage> {
  const { data, response } = await api.GET("/api/v1/activities/{activity_id}/messages", {
    params: { path: { activity_id: activityId }, query },
  });
  if (response.status === 403 || response.status === 404) throw new AppError("chat:room.gone");
  if (!data) throw new AppError("chat:room.failed");
  return data;
}

/** Marks the room read through `messageId` (the server keeps the furthest one). */
export async function markRead(
  queryClient: QueryClient,
  account: string,
  activityId: string,
  messageId: string,
) {
  const { response } = await browserMutation((headers) => {
    if (!isCurrentAccount(queryClient, account)) throw new AppError("chat:room.failed");
    return api.POST("/api/v1/activities/{activity_id}/chat/read", {
      headers,
      params: { path: { activity_id: activityId } },
      body: { message_id: messageId },
    });
  });
  return response.ok;
}

/** Mutes the room until `mutedUntil`, or lifts the mute with null. */
export async function setMute(
  queryClient: QueryClient,
  account: string,
  activityId: string,
  mutedUntil: string | null,
) {
  const { response } = await browserMutation((headers) => {
    if (!isCurrentAccount(queryClient, account)) throw new AppError("chat:panel.muteFailed");
    return api.PUT("/api/v1/activities/{activity_id}/chat/mute", {
      headers,
      params: { path: { activity_id: activityId } },
      body: { muted_until: mutedUntil },
    });
  });
  if (!response.ok) throw new AppError("chat:panel.muteFailed");
}

/** The text of a refused poll request: its error code, or the generic failure. */
function pollError(status: number, code: string | undefined, fallback: TranslationKey) {
  if (status === 429) return new AppError("errors:chat.rateLimited");
  switch (code) {
    case "POLL_LIMIT_REACHED":
      return new AppError("errors:chat.pollLimit");
    case "POLL_CLOSED":
      return new AppError("errors:chat.pollClosed");
    case "CHAT_READ_ONLY":
      return new AppError("chat:room.readOnly");
    default:
      return new AppError(fallback);
  }
}

/** Starts a poll. The same `client_message_id` and payload give back the poll already made. */
export async function createChatPoll(
  queryClient: QueryClient,
  account: string,
  activity_id: string,
  body: Schemas["CreatePoll"],
) {
  const { data, error, response } = await browserMutation((headers) => {
    if (!isCurrentAccount(queryClient, account)) throw new AppError("errors:chat.pollFailed");
    return api.POST("/api/v1/activities/{activity_id}/polls", {
      headers,
      params: { path: { activity_id } },
      body,
    });
  });
  if (!data) throw pollError(response.status, error?.error.code, "errors:chat.pollFailed");
  return data;
}

/** Casts or changes the viewer's vote (`optionId`), or withdraws it (null). Returns the poll. */
export async function setPollVote(
  queryClient: QueryClient,
  account: string,
  activity_id: string,
  message_id: string,
  optionId: string | null,
) {
  const { data, error, response } = await browserMutation((headers) => {
    if (!isCurrentAccount(queryClient, account)) throw new AppError("errors:chat.voteFailed");
    const params = { path: { activity_id, message_id } };
    const path = "/api/v1/activities/{activity_id}/polls/{message_id}/vote";
    return optionId === null
      ? api.DELETE(path, { headers, params })
      : api.PUT(path, { headers, params, body: { option_id: optionId } });
  });
  if (!data) throw pollError(response.status, error?.error.code, "errors:chat.voteFailed");
  return data;
}
