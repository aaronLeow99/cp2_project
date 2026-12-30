import { createElement, Fragment } from "react";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { server } from "../../test/server";
import { watchNotifications } from "./watch";

const listeners: ((event: { type: string; activityId?: string }) => void)[] = [];
vi.mock("../realtime/socket", () => ({
  subscribeRealtime: (_client: unknown, _account: string, listener: (event: never) => void) => {
    listeners.push(listener as never);
    return () => undefined;
  },
}));

function serve(state: { unread: number; requests: string[] }) {
  server.use(
    http.get("*/api/v1/notifications", ({ request }) => {
      state.requests.push(new URL(request.url).search);
      return HttpResponse.json({ items: [], next_cursor: null, unread_count: state.unread });
    }),
  );
}

afterEach(() => {
  listeners.length = 0;
});

describe("watchNotifications", () => {
  it("asks for the count once with one row, then again on a new notification and a reconnect", async () => {
    const state = { unread: 2, requests: [] as string[] };
    serve(state);
    const seen: number[] = [];
    const stop = watchNotifications(
      renderWithProviders(createElement(Fragment)).client,
      "account",
      (count) => seen.push(count),
    );
    await vi.waitFor(() => expect(seen.at(-1)).toBe(2));
    expect(state.requests).toEqual(["?limit=1"]);

    await vi.waitFor(() => expect(listeners).toHaveLength(1));
    state.unread = 3;
    listeners[0]?.({ type: "notification.created", activityId: "a" });
    await vi.waitFor(() => expect(seen.at(-1)).toBe(3));

    state.unread = 0;
    listeners[0]?.({ type: "resumed" });
    await vi.waitFor(() => expect(seen.at(-1)).toBe(0));
    expect(state.requests).toHaveLength(3);
    stop();
  });

  it("ignores other events", async () => {
    const state = { unread: 1, requests: [] as string[] };
    serve(state);
    const stop = watchNotifications(
      renderWithProviders(createElement(Fragment)).client,
      "account",
      () => undefined,
    );
    await vi.waitFor(() => expect(listeners).toHaveLength(1));
    await vi.waitFor(() => expect(state.requests).toHaveLength(1));
    listeners[0]?.({ type: "chat.message_created", activityId: "a" });
    listeners[0]?.({ type: "rsvp.updated", activityId: "a" });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(state.requests).toHaveLength(1);
    stop();
  });
});
