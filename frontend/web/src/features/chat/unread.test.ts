import { createElement, Fragment } from "react";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { server } from "../../test/server";
import { watchUnread } from "./unread";

const listeners: ((event: { type: string; activityId?: string }) => void)[] = [];
vi.mock("../realtime/socket", () => ({
  subscribeRealtime: (_client: unknown, _account: string, listener: (event: never) => void) => {
    listeners.push(listener as never);
    return () => undefined;
  },
}));

const chat = (unread: number, muted: string | null) => ({
  activity_id: crypto.randomUUID(),
  public_slug: "slug",
  title: "Chat",
  last_message: null,
  unread_count: unread,
  last_read_message_id: null,
  joined_at: "2026-12-01T00:00:00Z",
  muted_until: muted,
  read_only: false,
});

function serve(state: { items: ReturnType<typeof chat>[]; requests: number }) {
  server.use(
    http.get("*/api/v1/chats", () => {
      state.requests += 1;
      return HttpResponse.json({ items: state.items, next_cursor: null });
    }),
  );
}

afterEach(() => {
  listeners.length = 0;
});

describe("watchUnread", () => {
  it("asks for chats once, shows a dot for an unmuted unread chat, and follows new messages", async () => {
    const state = { items: [chat(0, null)], requests: 0 };
    serve(state);
    const seen: boolean[] = [];
    const stop = watchUnread(
      renderWithProviders(createElement(Fragment)).client,
      "account",
      (dot) => seen.push(dot),
    );
    await vi.waitFor(() => expect(state.requests).toBe(1));
    await vi.waitFor(() => expect(seen.at(-1)).toBe(false));

    state.items = [chat(2, null)];
    await vi.waitFor(() => expect(listeners).toHaveLength(1));
    listeners[0]?.({ type: "chat.message_created", activityId: "a" });
    await vi.waitFor(() => expect(seen.at(-1)).toBe(true));
    expect(state.requests).toBe(2);
    stop();
  });

  it("does not count a muted chat", async () => {
    const state = { items: [chat(5, "2126-01-01T00:00:00Z")], requests: 0 };
    serve(state);
    const seen: boolean[] = [];
    const stop = watchUnread(
      renderWithProviders(createElement(Fragment)).client,
      "account",
      (dot) => seen.push(dot),
    );
    await vi.waitFor(() => expect(state.requests).toBe(1));
    await vi.waitFor(() => expect(seen).not.toHaveLength(0));
    expect(seen.every((dot) => dot === false)).toBe(true);
    stop();
  });
});
