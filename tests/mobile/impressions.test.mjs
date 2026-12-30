// The web's useImpressions test cases (frontend/web/src/features/recommend/hooks/useImpressions.test.ts)
// run against the mobile copy, plus the checks RQ1 depends on: the event types, the exact fields of
// each event, and one view per impression. The browser parts of the web test (IntersectionObserver,
// document visibility, pagehide) map to setVisible, setForeground and the cleanup.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";

import { openActivitySheet, useActivitySheet } from "../../frontend/mobile/src/l4-features/discovery/activity-sheet.ts";
import {
  BATCH_MAX,
  EventQueue,
  FLUSH_AT,
  FLUSH_MS,
  ImpressionTracker,
  MAX_ATTEMPTS,
  VIEW_MS,
  resetViewed,
} from "../../frontend/mobile/src/l4-features/discovery/impressions.ts";

let serial = 0;
/** A fresh impression id: views are counted once per id for the whole app run. */
const impression = () => `fixture-impression-${(serial += 1)}`;

function recorder(result = "accepted") {
  const sent = [];
  const send = (events, urgent = false) => {
    sent.push({ events, urgent });
    return result === "fail" ? Promise.reject(new Error("offline")) : Promise.resolve(result);
  };
  return { sent, send };
}

const START = Date.parse("2026-12-11T04:00:00Z");
const flushPromises = () => new Promise((resolve) => setImmediate(resolve));
async function wait(ms) {
  mock.timers.tick(ms);
  await flushPromises();
}
const views = (sent) => sent.flatMap((batch) => batch.events).filter((e) => e.type === "view");

beforeEach(() => {
  resetViewed();
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: START });
});
afterEach(() => mock.timers.reset());

describe("ImpressionTracker", () => {
  test("counts a view after 1 s at least half visible and sends it on the 5 s flush", async () => {
    const { sent, send } = recorder();
    const tracker = new ImpressionTracker(send);
    tracker.start();
    const id = impression();
    tracker.setVisible(id, true);
    await wait(VIEW_MS);
    assert.deepEqual(sent, []);
    await wait(FLUSH_MS);
    assert.deepEqual(sent, [
      {
        events: [{ impression_id: id, type: "view", occurred_at: "2026-12-11T04:00:01.000Z" }],
        urgent: false,
      },
    ]);
  });

  test("does not count a card that leaves before 1 s", async () => {
    const { sent, send } = recorder();
    const tracker = new ImpressionTracker(send);
    tracker.start();
    const leaving = impression();
    tracker.setVisible(leaving, true);
    await wait(VIEW_MS - 100);
    tracker.setVisible(leaving, false);
    await wait(FLUSH_MS);
    assert.deepEqual(views(sent), []);
  });

  test("restarts the second when the app goes to the background and returns", async () => {
    const { sent, send } = recorder();
    const tracker = new ImpressionTracker(send);
    tracker.start();
    const id = impression();
    tracker.setVisible(id, true);
    await wait(VIEW_MS - 100);
    tracker.setForeground(false);
    await wait(VIEW_MS);
    assert.deepEqual(views(sent), []);
    tracker.setForeground(true);
    await wait(VIEW_MS - 100);
    assert.deepEqual(views(sent), []);
    await wait(100);
    await wait(FLUSH_MS);
    assert.deepEqual(views(sent).map((e) => e.impression_id), [id]);
  });

  test("a card behind the activity's sheet is not seen until the sheet has closed", async () => {
    const { sent, send } = recorder();
    const tracker = new ImpressionTracker(send);
    tracker.start();
    // As Home does it: it listens to the sheet and is not drawn again.
    const stop = useActivitySheet.subscribe(() => tracker.setForeground(!useActivitySheet.getState().open));
    const id = impression();
    tracker.setVisible(id, true);
    await wait(VIEW_MS - 100);
    openActivitySheet({ id: "opened" }, { source: "for_you" });
    await wait(VIEW_MS * 3);
    assert.deepEqual(views(sent), []);
    useActivitySheet.getState().close();
    await wait(VIEW_MS - 100);
    assert.deepEqual(views(sent), []);
    await wait(100);
    await wait(FLUSH_MS);
    assert.deepEqual(views(sent).map((e) => e.impression_id), [id]);
    stop();
    useActivitySheet.getState().reset();
  });

  test("counts one view per impression even when the card comes back", async () => {
    const { sent, send } = recorder();
    const tracker = new ImpressionTracker(send);
    tracker.start();
    const id = impression();
    tracker.setVisible(id, true);
    await wait(VIEW_MS);
    tracker.setVisible(id, false);
    tracker.setVisible(id, true);
    await wait(VIEW_MS + FLUSH_MS);
    assert.equal(views(sent).length, 1);
  });

  test("one view per impression across trackers in the same app run", async () => {
    const { sent, send } = recorder();
    const id = impression();
    for (let mount = 0; mount < 2; mount += 1) {
      const tracker = new ImpressionTracker(send);
      const stop = tracker.start();
      tracker.setVisible(id, true);
      await wait(VIEW_MS);
      stop();
      await wait(0);
    }
    assert.equal(views(sent).length, 1);
  });

  test("sends a click at once and never turns it into a view", async () => {
    const { sent, send } = recorder();
    const tracker = new ImpressionTracker(send);
    tracker.start();
    const id = impression();
    tracker.click(id);
    await wait(0);
    assert.deepEqual(sent, [
      {
        events: [{ impression_id: id, type: "click", occurred_at: "2026-12-11T04:00:00.000Z" }],
        urgent: true,
      },
    ]);
    await wait(FLUSH_MS);
    assert.deepEqual(views(sent), []);
  });

  test("a click on a viewed card is a second event of another type, not a duplicate view", async () => {
    const { sent, send } = recorder();
    const tracker = new ImpressionTracker(send);
    tracker.start();
    const id = impression();
    tracker.setVisible(id, true);
    await wait(VIEW_MS);
    tracker.click(id);
    await wait(FLUSH_MS);
    const types = sent.flatMap((batch) => batch.events).map((e) => `${e.type}:${e.impression_id}`);
    assert.deepEqual(types.sort(), [`click:${id}`, `view:${id}`].sort());
  });

  test("events carry exactly an impression id, a type and an ISO time", async () => {
    const { sent, send } = recorder();
    const tracker = new ImpressionTracker(send);
    tracker.start();
    const id = impression();
    tracker.setVisible(id, true);
    await wait(VIEW_MS);
    tracker.click(id);
    await wait(FLUSH_MS);
    for (const event of sent.flatMap((batch) => batch.events)) {
      assert.deepEqual(Object.keys(event).sort(), ["impression_id", "occurred_at", "type"]);
      assert.ok(["view", "click"].includes(event.type));
      assert.equal(new Date(event.occurred_at).toISOString(), event.occurred_at);
    }
  });

  test("flushes at once when the app goes to the background and on cleanup", async () => {
    const { sent, send } = recorder();
    const tracker = new ImpressionTracker(send);
    const stop = tracker.start();
    for (const leave of [() => tracker.setForeground(false), () => stop()]) {
      tracker.setForeground(true);
      tracker.setVisible(impression(), true);
      await wait(VIEW_MS);
      leave();
      await wait(0);
      assert.equal(sent.at(-1)?.urgent, true);
    }
    assert.equal(views(sent).length, 2);
  });
});

describe("EventQueue", () => {
  const event = (index) => ({
    impression_id: `fixture-queue-${index}`,
    type: "click",
    occurred_at: "2026-12-11T04:00:00Z",
  });

  test("flushes on its own at 20 events", async () => {
    const { sent, send } = recorder();
    const queue = new EventQueue(send);
    for (let index = 0; index < FLUSH_AT - 1; index += 1) queue.add(event(index));
    assert.deepEqual(sent, []);
    queue.add(event(FLUSH_AT));
    await flushPromises();
    assert.deepEqual(sent.map((batch) => batch.events.length), [FLUSH_AT]);
  });

  test("sends at most 50 events per request", async () => {
    const { sent, send } = recorder();
    const queue = new EventQueue(send);
    // Bypass the 20-event trigger to build a backlog, as after a failed flush.
    const backlog = Array.from({ length: 120 }, (_, index) => event(index));
    for (const item of backlog) queue["pending"].push({ event: item, attempts: 0 });
    await queue.flush();
    assert.deepEqual(sent.map((batch) => batch.events.length), [BATCH_MAX, BATCH_MAX, 20]);
    assert.deepEqual(sent.flatMap((batch) => batch.events), backlog);
  });

  test("retries a failed batch on later flushes, 3 attempts in all", async () => {
    const { sent, send } = recorder("fail");
    const queue = new EventQueue(send);
    queue.add(event(1));
    await queue.flush();
    await queue.flush();
    assert.equal(queue.size, 1);
    await queue.flush();
    assert.equal(queue.size, 0);
    await queue.flush();
    assert.equal(sent.length, MAX_ATTEMPTS);
  });

  test("drops a batch the server rejects", async () => {
    const { sent, send } = recorder("rejected");
    const queue = new EventQueue(send);
    queue.add(event(1));
    await queue.flush();
    await queue.flush();
    assert.equal(sent.length, 1);
    assert.equal(queue.size, 0);
  });
});

test("the thresholds are the web's", () => {
  assert.deepEqual([VIEW_MS, FLUSH_MS, FLUSH_AT, BATCH_MAX, MAX_ATTEMPTS], [1000, 5000, 20, 50, 3]);
});
