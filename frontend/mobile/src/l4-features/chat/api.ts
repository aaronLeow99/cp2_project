// The chat endpoints, after the web's features/chat/api.ts.
import { apiErrorCode } from "@gatherx/i18n/api-errors";

import { AppError, type TranslationKey } from "../../lib/errors";
import { api, authorized } from "../auth/authorized";
import type { ChatMessage, ChatPoll, MessagePage, PollRequest } from "./models";

export const chatKeys = {
  /** Every cached chat query: the list, the dot and the rooms. */
  all: ["chats"] as const,
  list: ["chats", "list"] as const,
  dot: ["chats", "dot"] as const,
  room: (activityId: string) => ["chats", "room", activityId] as const,
};

/** One page of the viewer's chats, most recent activity first. */
export async function listChats(limit: number, cursor?: string, signal?: AbortSignal) {
  const { data } = await authorized((auth) => api.GET("/api/v1/chats", { params: { query: { limit, cursor } }, ...auth }), signal);
  if (!data) throw new AppError("chat:list.failed");
  return data;
}

/**
 * One page of a room's history. Without a cursor: the newest messages, oldest first. `before`
 * pages back in time, `after` forward from a message the app already has.
 */
export async function getMessages(
  activityId: string,
  query: { limit: number; before?: string; after?: string },
  signal?: AbortSignal,
): Promise<MessagePage> {
  const { data, response } = await authorized(
    (auth) => api.GET("/api/v1/activities/{activity_id}/messages", { params: { path: { activity_id: activityId }, query }, ...auth }),
    signal,
  );
  if (response.status === 403 || response.status === 404) throw new AppError("chat:room.gone");
  if (!data) throw new AppError("chat:room.failed");
  return data;
}

export async function sendChatMessage(activityId: string, clientMessageId: string, text: string): Promise<ChatMessage> {
  const { data, response } = await authorized((auth) =>
    api.POST("/api/v1/activities/{activity_id}/messages", {
      params: { path: { activity_id: activityId } },
      body: { client_message_id: clientMessageId, body: text },
      ...auth,
    }),
  );
  if (response.status === 429) throw new AppError("errors:chat.rateLimited");
  if (!data) throw new AppError("errors:chat.sendFailed");
  return data;
}

/** Marks the room read through `messageId` (the server keeps the furthest one). */
export async function markRead(activityId: string, messageId: string): Promise<void> {
  const { response } = await authorized((auth) =>
    api.POST("/api/v1/activities/{activity_id}/chat/read", {
      params: { path: { activity_id: activityId } },
      body: { message_id: messageId },
      ...auth,
    }),
  );
  if (!response.ok) throw new AppError("chat:room.failed");
}

/** Mutes the room until `mutedUntil`, or lifts the mute with null. */
export async function setMute(activityId: string, mutedUntil: string | null): Promise<void> {
  const { response } = await authorized((auth) =>
    api.PUT("/api/v1/activities/{activity_id}/chat/mute", {
      params: { path: { activity_id: activityId } },
      body: { muted_until: mutedUntil },
      ...auth,
    }),
  );
  if (!response.ok) throw new AppError("chat:panel.muteFailed");
}

/** The text of a refused poll request: its error code, or the general failure. */
function pollError(status: number, error: unknown, fallback: TranslationKey): AppError {
  if (status === 429) return new AppError("errors:chat.rateLimited");
  switch (apiErrorCode(error)) {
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
export async function createChatPoll(activityId: string, body: PollRequest): Promise<ChatMessage> {
  const { data, error, response } = await authorized((auth) =>
    api.POST("/api/v1/activities/{activity_id}/polls", { params: { path: { activity_id: activityId } }, body, ...auth }),
  );
  if (!data) throw pollError(response.status, error, "errors:chat.pollFailed");
  return data;
}

/** Casts or changes the viewer's vote (`optionId`), or withdraws it (null). Returns the poll. */
export async function setPollVote(activityId: string, messageId: string, optionId: string | null): Promise<ChatPoll> {
  const params = { path: { activity_id: activityId, message_id: messageId } };
  const path = "/api/v1/activities/{activity_id}/polls/{message_id}/vote";
  const { data, error, response } = await authorized<ChatPoll>((auth) =>
    optionId === null ? api.DELETE(path, { params, ...auth }) : api.PUT(path, { params, body: { option_id: optionId }, ...auth }),
  );
  if (!data) throw pollError(response.status, error, "errors:chat.voteFailed");
  return data;
}
