// The cached pages of one room, newest page first, after the web's useChatRoom.ts. Messages are kept
// once by id; the server's order is kept. No React Native APIs here.
import type { InfiniteData } from "@tanstack/react-query";

import type { ChatMessage, ChatPoll, MessagePage } from "./models";

export type Pages = InfiniteData<MessagePage, string | undefined>;
type Held = Pick<InfiniteData<MessagePage>, "pages"> | undefined;

/** Adds messages to the newest page, skipping any the cache already holds. */
export function append(data: Pages | undefined, added: readonly ChatMessage[], readOnly: boolean): Pages | undefined {
  const newest = data?.pages[0];
  if (!data || !newest) return data;
  const known = new Set(data.pages.flatMap((page) => page.items.map((item) => item.id)));
  const fresh = added.filter((item) => !known.has(item.id));
  return { ...data, pages: [{ ...newest, items: [...newest.items, ...fresh], read_only: readOnly }, ...data.pages.slice(1)] };
}

/** Applies `change` to the poll of one message, wherever its page is. */
export function patchPoll(data: Pages | undefined, messageId: string, change: (poll: ChatPoll) => ChatPoll): Pages | undefined {
  if (!data) return data;
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.map((item) => (item.id === messageId && item.poll ? { ...item, poll: change(item.poll) } : item)),
    })),
  };
}

/** Every message held, oldest first. */
export function messagesOf(data: Held): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const page of [...(data?.pages ?? [])].reverse()) for (const item of page.items) if (!byId.has(item.id)) byId.set(item.id, item);
  return [...byId.values()];
}

/** The last message held, from which a catch-up starts. */
export function lastIdOf(data: Pages | undefined): string | undefined {
  return data?.pages.find((page) => page.items.length > 0)?.items.at(-1)?.id;
}

export function holdsPoll(data: Pages | undefined): boolean {
  return data?.pages.some((page) => page.items.some((item) => item.poll)) ?? false;
}
