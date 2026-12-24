import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeIntersectionObserver } from "../../../test/intersection";
import type { RecommendationEvent } from "../api";
import {
  BATCH_MAX,
  EventQueue,
  FLUSH_AT,
  FLUSH_MS,
  useImpressions,
  VIEW_MS,
} from "./useImpressions";

type Sent = { events: RecommendationEvent[]; keepalive: boolean };

let visibility: DocumentVisibilityState = "visible";
let serial = 0;
/** A fresh impression id: views are counted once per id for the whole page load. */
const impression = () => `fixture-impression-${(serial += 1)}`;

function recorder(result: "accepted" | "rejected" | "fail" = "accepted") {
  const sent: Sent[] = [];
  const send = vi.fn((events: RecommendationEvent[], keepalive = false) => {
    sent.push({ events, keepalive });
    return result === "fail" ? Promise.reject(new Error("offline")) : Promise.resolve(result);
  });
  return { sent, send };
}

function setVisibility(state: DocumentVisibilityState) {
  visibility = state;
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

function mount(send: ReturnType<typeof recorder>["send"], covered = false) {
  const hook = renderHook((over: boolean) => useImpressions(over, send), {
    initialProps: covered,
  });
  const card = (id: string) => {
    const element = document.createElement("div");
    act(() => hook.result.current.track(id)(element));
    return element;
  };
  return { ...hook, card };
}

const show = (element: Element, ratio: number) =>
  act(() => FakeIntersectionObserver.show(element, ratio));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const views = (sent: Sent[]) =>
  sent.flatMap((batch) => batch.events).filter((e) => e.type === "view");

describe("useImpressions", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-11T04:00:00Z"));
    visibility = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("counts no view while the activity panel covers the cards, and starts anew after it", async () => {
    const { sent, send } = recorder();
    const { card, rerender } = mount(send);
    const element = card(impression());
    show(element, 1);
    await wait(VIEW_MS - 100);
    rerender(true);
    await wait(VIEW_MS + FLUSH_MS);
    expect(views(sent)).toEqual([]);
    rerender(false);
    show(element, 1);
    await wait(VIEW_MS + FLUSH_MS);
    expect(views(sent)).toHaveLength(1);
  });

  it("counts a view after 1 s at least half visible and sends it on the 5 s flush", async () => {
    const { sent, send } = recorder();
    const { card } = mount(send);
    const id = impression();
    show(card(id), 0.6);
    await wait(VIEW_MS);
    expect(sent).toEqual([]);
    await wait(FLUSH_MS);
    expect(sent).toEqual([
      {
        events: [{ impression_id: id, type: "view", occurred_at: "2026-12-11T04:00:01.000Z" }],
        keepalive: false,
      },
    ]);
  });

  it("does not count a card that leaves, or is less than half visible, before 1 s", async () => {
    const { sent, send } = recorder();
    const { card } = mount(send);
    const leaving = card(impression());
    show(leaving, 0.8);
    await wait(VIEW_MS - 100);
    show(leaving, 0.2);
    show(card(impression()), 0.4);
    await wait(FLUSH_MS);
    expect(views(sent)).toEqual([]);
  });

  it("restarts the second when the page is hidden and shown again", async () => {
    const { sent, send } = recorder();
    const { card } = mount(send);
    const id = impression();
    show(card(id), 1);
    await wait(VIEW_MS - 100);
    setVisibility("hidden");
    await wait(VIEW_MS);
    expect(views(sent)).toEqual([]);
    setVisibility("visible");
    await wait(VIEW_MS - 100);
    expect(views(sent)).toEqual([]);
    await wait(100);
    await wait(FLUSH_MS);
    expect(views(sent).map((e) => e.impression_id)).toEqual([id]);
  });

  it("counts one view per impression even when the card comes back", async () => {
    const { sent, send } = recorder();
    const { card } = mount(send);
    const element = card(impression());
    show(element, 1);
    await wait(VIEW_MS);
    show(element, 0);
    show(element, 1);
    await wait(VIEW_MS + FLUSH_MS);
    expect(views(sent)).toHaveLength(1);
  });

  it("sends a click at once with keepalive and never turns it into a view", async () => {
    const { sent, send } = recorder();
    const { result } = mount(send);
    const id = impression();
    act(() => result.current.click(id));
    await wait(0);
    expect(sent).toEqual([
      {
        events: [{ impression_id: id, type: "click", occurred_at: "2026-12-11T04:00:00.000Z" }],
        keepalive: true,
      },
    ]);
    await wait(FLUSH_MS);
    expect(views(sent)).toEqual([]);
  });

  it("flushes with keepalive when the page is hidden, on pagehide and on unmount", async () => {
    const { sent, send } = recorder();
    const { card, unmount } = mount(send);
    for (const leave of [
      () => setVisibility("hidden"),
      () => act(() => window.dispatchEvent(new Event("pagehide"))),
      () => unmount(),
    ]) {
      visibility = "visible";
      show(card(impression()), 1);
      await wait(VIEW_MS);
      leave();
      await wait(0);
      expect(sent.at(-1)?.keepalive).toBe(true);
    }
    expect(views(sent)).toHaveLength(3);
  });
});

describe("EventQueue", () => {
  const event = (index: number): RecommendationEvent => ({
    impression_id: `fixture-queue-${index}`,
    type: "click",
    occurred_at: "2026-12-11T04:00:00Z",
  });

  it("flushes on its own at 20 events", async () => {
    const { sent, send } = recorder();
    const queue = new EventQueue(send);
    for (let index = 0; index < FLUSH_AT - 1; index += 1) queue.add(event(index));
    expect(sent).toEqual([]);
    queue.add(event(FLUSH_AT));
    await Promise.resolve();
    expect(sent.map((batch) => batch.events.length)).toEqual([FLUSH_AT]);
  });

  it("sends at most 50 events per request", async () => {
    const { sent, send } = recorder();
    const queue = new EventQueue(send);
    // Bypass the 20-event trigger to build a backlog, as after a failed flush.
    const backlog = Array.from({ length: 120 }, (_, index) => event(index));
    for (const item of backlog) queue["pending"].push({ event: item, attempts: 0 });
    await queue.flush();
    expect(sent.map((batch) => batch.events.length)).toEqual([BATCH_MAX, BATCH_MAX, 20]);
    expect(sent.flatMap((batch) => batch.events)).toEqual(backlog);
  });

  it("retries a failed batch on later flushes, 3 attempts in all", async () => {
    const { sent, send } = recorder("fail");
    const queue = new EventQueue(send);
    queue.add(event(1));
    await queue.flush();
    await queue.flush();
    expect(queue.size).toBe(1);
    await queue.flush();
    expect(queue.size).toBe(0);
    await queue.flush();
    expect(sent).toHaveLength(3);
  });

  it("drops a batch the server rejects", async () => {
    const { sent, send } = recorder("rejected");
    const queue = new EventQueue(send);
    queue.add(event(1));
    await queue.flush();
    await queue.flush();
    expect(sent).toHaveLength(1);
    expect(queue.size).toBe(0);
  });
});
