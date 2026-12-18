import { useInfiniteQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "../auth/api";
import { isCurrentAccount, privateKey } from "../auth/session-cache";
import { AppError } from "../../lib/errors";
import {
  chatKeys,
  createChatPoll,
  getMessages,
  markRead,
  sendChatMessage,
  setPollVote,
  type ChatMessage,
  type ChatPoll,
  type MessagePage,
} from "./api";
import { applyPollEvent, mergePoll, pollEvent, type PendingMessage } from "./timeline";

const PAGE = 30;

type Pages = InfiniteData<MessagePage, string | undefined>;

/** Adds messages to the newest page, skipping any the cache already holds (by id). */
function append(
  data: Pages | undefined,
  added: readonly ChatMessage[],
  readOnly: boolean,
): Pages | undefined {
  if (!data) return data;
  const known = new Set(data.pages.flatMap((page) => page.items.map((item) => item.id)));
  const fresh = added.filter((item) => !known.has(item.id));
  const [newest, ...older] = data.pages;
  if (!newest) return data;
  return {
    ...data,
    pages: [{ ...newest, items: [...newest.items, ...fresh], read_only: readOnly }, ...older],
  };
}

/** Applies `change` to the poll of one message, wherever its page is. */
function patchPoll(
  data: Pages | undefined,
  messageId: string,
  change: (poll: ChatPoll) => ChatPoll,
): Pages | undefined {
  if (!data) return data;
  return {
    ...data,
    pages: data.pages.map((page) =>
      page.items.some((item) => item.id === messageId && item.poll)
        ? {
            ...page,
            items: page.items.map((item) =>
              item.id === messageId && item.poll ? { ...item, poll: change(item.poll) } : item,
            ),
          }
        : page,
    ),
  };
}

/**
 * One room (T-W4.04): the history newest page first with older pages on demand, the viewer's pending
 * sends, live updates and "read through". REST is authoritative: a socket event only says that
 * there is something to fetch, and the fetch asks for what comes after the last message held.
 */
export function useChatRoom(activityId: string | undefined, atBottom: boolean) {
  const account = useSession().data?.id;
  const viewerId = account;
  const client = useQueryClient();
  const key = useMemo(
    () => privateKey(account, ...chatKeys.room(activityId ?? "")),
    [account, activityId],
  );

  const history = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) => getMessages(activityId ?? "", { limit: PAGE, before: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    enabled: Boolean(account && activityId),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: (count, error) =>
      !(error instanceof AppError && error.key === "chat:room.gone") && count < 2,
  });

  const messages = useMemo(() => {
    const pages = history.data?.pages ?? [];
    const seen = new Set<string>();
    const ordered: ChatMessage[] = [];
    for (const page of [...pages].reverse()) {
      for (const item of page.items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        ordered.push(item);
      }
    }
    return ordered;
  }, [history.data]);
  const readOnly = history.data?.pages[0]?.read_only ?? false;
  /** How many messages the older pages hold: the Virtuoso index shifts by this when it grows. */
  const olderCount = useMemo(
    () =>
      (history.data?.pages.slice(1) ?? []).reduce((total, page) => total + page.items.length, 0),
    [history.data],
  );

  const [pending, setPending] = useState<PendingMessage[]>([]);

  const refreshLists = useCallback(() => {
    void client.invalidateQueries({ queryKey: privateKey(account, ...chatKeys.list) });
    void client.invalidateQueries({ queryKey: privateKey(account, ...chatKeys.dot) });
  }, [account, client]);

  /** Fetches everything after the last message held and adds it, page by page. */
  const catchUp = useCallback(async () => {
    if (!activityId || !account) return;
    let last = client.getQueryData<Pages>(key)?.pages[0]?.items.at(-1)?.id;
    if (!last) {
      await client.invalidateQueries({ queryKey: key });
      return;
    }
    for (let guard = 0; guard < 20 && last; guard++) {
      const page = await getMessages(activityId, { limit: 100, after: last });
      if (!isCurrentAccount(client, account)) return;
      client.setQueryData<Pages>(key, (data) => append(data, page.items, page.read_only));
      last = page.next_cursor ? page.items.at(-1)?.id : undefined;
    }
  }, [account, activityId, client, key]);

  // Live: `chat.message_created` and a reconnect fetch what is new; a cancellation or a lost seat
  // refetches the room (the page reads the read-only flag and the access error from it).
  useEffect(() => {
    if (!account || !activityId) return;
    let disposed = false;
    let unsubscribe: (() => void) | undefined;
    void import("../realtime/socket").then(({ subscribeRealtime }) => {
      if (disposed || !isCurrentAccount(client, account)) return;
      unsubscribe = subscribeRealtime(client, account, (event) => {
        if (!isCurrentAccount(client, account)) return;
        if (event.type === "resumed") {
          void catchUp().catch(() => undefined);
          refreshLists();
          // Poll counts that changed while the socket was away are in no later message.
          const held = client.getQueryData<Pages>(key);
          if (held?.pages.some((page) => page.items.some((item) => item.poll)))
            void client.invalidateQueries({ queryKey: key });
          return;
        }
        if (event.activityId !== activityId) return;
        if (event.type === "chat.message_created") {
          void catchUp().catch(() => undefined);
          refreshLists();
        } else if (event.type === "chat.poll_updated") {
          // Counts only, and only when newer than the revision held (REST stays authoritative).
          const change = pollEvent(event.payload);
          if (change)
            client.setQueryData<Pages>(key, (data) =>
              patchPoll(data, change.messageId, (poll) => applyPollEvent(poll, change)),
            );
        } else if (
          event.type === "activity.cancelled" ||
          event.type === "activity.access_changed"
        ) {
          void client.invalidateQueries({ queryKey: key });
          refreshLists();
        }
      });
    });
    const onFocus = () => void catchUp().catch(() => undefined);
    window.addEventListener("focus", onFocus);
    return () => {
      disposed = true;
      unsubscribe?.();
      window.removeEventListener("focus", onFocus);
    };
  }, [account, activityId, catchUp, client, key, refreshLists]);

  const deliver = useCallback(
    async (item: PendingMessage) => {
      if (!account || !activityId) return;
      setPending((list) =>
        list.map((entry) =>
          entry.clientId === item.clientId ? { ...entry, status: "sending" } : entry,
        ),
      );
      try {
        const sent = await sendChatMessage(client, account, activityId, {
          client_message_id: item.clientId,
          body: item.body,
        });
        client.setQueryData<Pages>(key, (data) => append(data, [sent], false));
        setPending((list) => list.filter((entry) => entry.clientId !== item.clientId));
        refreshLists();
      } catch (cause) {
        setPending((list) =>
          list.map((entry) =>
            entry.clientId === item.clientId ? { ...entry, status: "failed" } : entry,
          ),
        );
        throw cause;
      }
    },
    [account, activityId, client, key, refreshLists],
  );

  const send = useCallback(
    (body: string) => {
      const item: PendingMessage = {
        clientId: crypto.randomUUID(),
        body,
        status: "sending",
        createdAt: new Date().toISOString(),
      };
      setPending((list) => [...list, item]);
      return deliver(item);
    },
    [deliver],
  );
  const retry = useCallback(
    (clientId: string) => {
      const item = pending.find((entry) => entry.clientId === clientId);
      return item ? deliver(item) : Promise.resolve();
    },
    [deliver, pending],
  );

  /** Starts a poll; it appears in the room like a sent message. */
  const createPoll = useCallback(
    async (body: Parameters<typeof createChatPoll>[3]) => {
      if (!account || !activityId) return;
      const message = await createChatPoll(client, account, activityId, body);
      if (!isCurrentAccount(client, account)) return;
      client.setQueryData<Pages>(key, (data) => append(data, [message], false));
      refreshLists();
    },
    [account, activityId, client, key, refreshLists],
  );

  /** Reads the room again: a poll's deadline has passed, or the server says it is closed. */
  const refresh = useCallback(() => client.invalidateQueries({ queryKey: key }), [client, key]);

  /** Casts, changes (`optionId`) or withdraws (null) the viewer's vote in one poll. */
  const vote = useCallback(
    async (messageId: string, optionId: string | null) => {
      if (!account || !activityId) return;
      try {
        const poll = await setPollVote(client, account, activityId, messageId, optionId);
        if (!isCurrentAccount(client, account)) return;
        client.setQueryData<Pages>(key, (data) =>
          patchPoll(data, messageId, (held) => mergePoll(held, poll)),
        );
      } catch (cause) {
        // The poll closed, or the chat went read-only, since this page was read.
        if (
          cause instanceof AppError &&
          (cause.key === "errors:chat.pollClosed" || cause.key === "chat:room.readOnly")
        )
          void refresh();
        throw cause;
      }
    },
    [account, activityId, client, key, refresh],
  );

  // Read through the last message while the tab is visible and focused and the reader is at the
  // bottom, debounced by one second.
  const lastId = messages.at(-1)?.id;
  const sentThrough = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!account || !activityId || !lastId || !atBottom || sentThrough.current === lastId) return;
    const timer = window.setTimeout(() => {
      if (document.visibilityState !== "visible" || !document.hasFocus()) return;
      sentThrough.current = lastId;
      void markRead(client, account, activityId, lastId).then((ok) => {
        if (ok) refreshLists();
        else sentThrough.current = undefined;
      });
    }, 1_000);
    return () => window.clearTimeout(timer);
  }, [account, activityId, atBottom, client, lastId, refreshLists]);

  return {
    viewerId,
    history,
    messages,
    pending,
    readOnly,
    olderCount,
    send,
    retry,
    catchUp,
    createPoll,
    vote,
    refresh,
  };
}
