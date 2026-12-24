import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";

import { AppError, shouldRetry } from "../../lib/errors";
import { newId } from "../../lib/uuid";
import { useRealtime } from "../realtime/mobile";
import { chatKeys, createChatPoll, getMessages, markRead, sendChatMessage, setPollVote } from "./api";
import type { PollRequest } from "./models";
import { append, holdsPoll, lastIdOf, messagesOf, patchPoll, type Pages } from "./pages";
import { applyPollEvent, mergePoll, pollEvent, type PendingMessage } from "./timeline";

const PAGE = 30;
const READ_DELAY_MS = 1_000;

/**
 * One room, after the web's useChatRoom.ts: the history newest page first with older pages on
 * demand, the viewer's pending sends, live updates and "read through". REST is authoritative: a
 * socket event only says that there is something to fetch, and the fetch asks for what comes after
 * the last message held. `reading` is true while the viewer looks at the newest message.
 */
export function useChatRoom(activityId: string, reading: boolean) {
  const client = useQueryClient();
  const key = useMemo(() => chatKeys.room(activityId), [activityId]);
  const [pending, setPending] = useState<PendingMessage[]>([]);

  const history = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam, signal }) => getMessages(activityId, { limit: PAGE, before: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: shouldRetry,
  });
  const messages = useMemo(() => messagesOf(history.data), [history.data]);

  const refreshLists = useCallback(() => {
    void client.invalidateQueries({ queryKey: chatKeys.list });
    void client.invalidateQueries({ queryKey: chatKeys.dot });
  }, [client]);
  /** Reads the room again: access changed, or a poll's deadline has passed. */
  const refresh = useCallback(() => client.invalidateQueries({ queryKey: key }), [client, key]);

  /** Fetches everything after the last message held and adds it, page by page. */
  const catchUp = useCallback(async () => {
    let last = lastIdOf(client.getQueryData<Pages>(key));
    if (!last) return refresh();
    for (let guard = 0; guard < 20 && last; guard++) {
      const page = await getMessages(activityId, { limit: 100, after: last });
      client.setQueryData<Pages>(key, (data) => append(data, page.items, page.read_only));
      last = page.next_cursor ? page.items.at(-1)?.id : undefined;
    }
  }, [activityId, client, key, refresh]);
  /** A catch-up that fails is tried again with the next event or connection. A lost seat closes the room. */
  const follow = () => {
    catchUp().catch((cause) => {
      if (cause instanceof AppError && cause.key === "chat:room.gone") void refresh();
    });
  };

  // The room was cached by an earlier visit: read what came since. A first visit has nothing yet.
  const onOpen = useEffectEvent(() => {
    if (client.getQueryData(key)) follow();
  });
  useEffect(() => onOpen(), [key]);

  useRealtime((event) => {
    if (event.type === "resumed") {
      if (!client.getQueryData(key)) return;
      // Poll counts that changed while the socket was away are in no later message.
      if (holdsPoll(client.getQueryData<Pages>(key))) void refresh();
      else follow();
      return;
    }
    if (event.activityId !== activityId) return;
    if (event.type === "chat.message_created") follow();
    else if (event.type === "chat.poll_updated") {
      const change = pollEvent(event.payload);
      if (change)
        client.setQueryData<Pages>(key, (data) => patchPoll(data, change.messageId, (poll) => applyPollEvent(poll, change)));
    } else if (event.type === "activity.cancelled" || event.type === "activity.access_changed") void refresh();
  });

  const mark = (clientId: string, status: PendingMessage["status"]) =>
    setPending((list) => list.map((entry) => (entry.clientId === clientId ? { ...entry, status } : entry)));

  async function deliver(item: PendingMessage): Promise<void> {
    mark(item.clientId, "sending");
    try {
      const sent = await sendChatMessage(activityId, item.clientId, item.body);
      client.setQueryData<Pages>(key, (data) => append(data, [sent], false));
      setPending((list) => list.filter((entry) => entry.clientId !== item.clientId));
      refreshLists();
    } catch (cause) {
      mark(item.clientId, "failed");
      throw cause;
    }
  }

  function send(body: string): Promise<void> {
    const item: PendingMessage = { clientId: newId(), body, status: "sending", createdAt: new Date().toISOString() };
    setPending((list) => [...list, item]);
    return deliver(item);
  }

  /** Sends a failed message again with the same id, so the server never posts it twice. */
  function retry(clientId: string): Promise<void> {
    const item = pending.find((entry) => entry.clientId === clientId && entry.status === "failed");
    return item ? deliver(item) : Promise.resolve();
  }

  async function createPoll(body: PollRequest): Promise<void> {
    const message = await createChatPoll(activityId, body);
    client.setQueryData<Pages>(key, (data) => append(data, [message], false));
    refreshLists();
  }

  async function vote(messageId: string, optionId: string | null): Promise<void> {
    try {
      const poll = await setPollVote(activityId, messageId, optionId);
      client.setQueryData<Pages>(key, (data) => patchPoll(data, messageId, (held) => mergePoll(held, poll)));
    } catch (cause) {
      // The poll closed, or the chat went read-only, since this page was read.
      if (cause instanceof AppError && (cause.key === "errors:chat.pollClosed" || cause.key === "chat:room.readOnly")) void refresh();
      throw cause;
    }
  }

  // Read through the last message once the viewer has looked at it for a second.
  const lastId = messages.at(-1)?.id;
  const sentThrough = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!lastId || !reading || sentThrough.current === lastId) return;
    const timer = setTimeout(() => {
      sentThrough.current = lastId;
      markRead(activityId, lastId).then(refreshLists, () => {
        sentThrough.current = undefined;
      });
    }, READ_DELAY_MS);
    return () => clearTimeout(timer);
  }, [activityId, lastId, reading, refreshLists]);

  return { history, messages, pending, readOnly: history.data?.pages[0]?.read_only ?? false, send, retry, createPoll, vote, refresh };
}
