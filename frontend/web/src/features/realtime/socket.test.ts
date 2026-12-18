import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { createElement, Fragment } from "react";
import { sessionKeys } from "../auth/session-cache";
import { subscribeRealtime } from "./socket";

const { ticket } = vi.hoisted(() => ({ ticket: vi.fn() }));

vi.mock("./api", () => ({ getSocketTicket: ticket }));

class FakeSocket {
  static readonly OPEN = 1;
  static instances: FakeSocket[] = [];
  readonly readyState = FakeSocket.OPEN;
  onopen?: () => void;
  onclose?: () => void;
  onmessage?: (event: { data: string }) => void;
  send = vi.fn();
  close = vi.fn();

  constructor(readonly url: URL) {
    FakeSocket.instances.push(this);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0);
  vi.stubGlobal("WebSocket", FakeSocket);
  FakeSocket.instances = [];
  ticket.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("shares a socket, deduplicates updates and retries with fresh tickets and backoff", async () => {
  const { client } = renderWithProviders(createElement(Fragment));
  client.setQueryData(sessionKeys.session, { id: "same" });
  ticket.mockResolvedValueOnce("first").mockResolvedValueOnce(null).mockResolvedValueOnce("next");
  const first = vi.fn();
  const second = vi.fn();
  const unsubscribe = subscribeRealtime(client, "same", first);
  const closeOther = subscribeRealtime(client, "same", second);
  try {
    await vi.advanceTimersByTimeAsync(0);
    expect(ticket).toHaveBeenCalledTimes(1);
    const [socket] = FakeSocket.instances;
    expect(socket.url.search).toBe("?ticket=first");
    socket.onopen?.();
    const data = JSON.stringify({
      event_id: "e",
      event_version: 1,
      activity_id: "a",
      event_type: "activity.access_changed",
    });
    socket.onmessage?.({ data });
    socket.onmessage?.({ data });
    expect(first.mock.calls).toEqual([
      [{ type: "resumed" }],
      [{ type: "activity.access_changed", activityId: "a" }],
    ]);
    expect(second.mock.calls).toEqual(first.mock.calls);
    socket.onclose?.();
    await vi.advanceTimersByTimeAsync(999);
    expect(ticket).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(ticket).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(ticket).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeSocket.instances[1].url.search).toBe("?ticket=next");
    FakeSocket.instances[1].onopen?.();
    expect(first).toHaveBeenLastCalledWith({ type: "resumed" });
    socket.onmessage?.({ data });
    expect(first).toHaveBeenCalledTimes(3);
  } finally {
    unsubscribe();
    closeOther();
  }
});

it("ignores late frames and closes the socket on switching accounts", async () => {
  const { client } = renderWithProviders(createElement(Fragment));
  client.setQueryData(sessionKeys.session, { id: "first" });
  ticket.mockResolvedValueOnce("first-ticket").mockResolvedValueOnce("second-ticket");
  const listener = vi.fn();
  const unsubscribe = subscribeRealtime(client, "first", listener);
  await vi.advanceTimersByTimeAsync(0);
  const [first] = FakeSocket.instances;
  first.onopen?.();
  client.setQueryData(sessionKeys.session, { id: "second" });
  const closeOther = subscribeRealtime(client, "second", vi.fn());
  try {
    await vi.advanceTimersByTimeAsync(0);
    first.onmessage?.({
      data: JSON.stringify({
        event_type: "rsvp.updated",
        event_version: 1,
        event_id: "late",
        activity_id: "private",
      }),
    });
    expect(first.close).toHaveBeenCalledOnce();
    expect(listener.mock.calls).toEqual([[{ type: "resumed" }]]);
    expect(FakeSocket.instances[1].url.search).toBe("?ticket=second-ticket");
  } finally {
    unsubscribe();
    closeOther();
  }
});
