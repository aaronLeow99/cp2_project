// The app's socket client: the web's socket.test.ts cases that apply, with a fake socket and clock.
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";

import { SessionRequired } from "../../frontend/mobile/src/lib/errors.ts";
import { mayHideDetails, Realtime } from "../../frontend/mobile/src/l4-features/realtime/socket.ts";

const settle = async () => {
  for (let turn = 0; turn < 5; turn++) await Promise.resolve();
};
const event = (id, over = {}) =>
  JSON.stringify({ event_id: id, event_version: 1, event_type: "chat.message_created", activity_id: "a1", payload: { message_id: "m1" }, ...over });

function setup(tickets = () => "ticket") {
  const sockets = [];
  let asked = 0;
  let ends = 0;
  const realtime = new Realtime({
    ended: () => ends++,
    ticket: async () => tickets(++asked),
    open: (ticket) => {
      const socket = { ticket, sent: [], closed: false, onopen: null, onmessage: null, onerror: null, onclose: null };
      socket.send = (data) => socket.sent.push(data);
      socket.close = () => {
        socket.closed = true;
      };
      sockets.push(socket);
      return socket;
    },
  });
  const events = [];
  const stop = realtime.subscribe((update) => events.push(update));
  return { realtime, sockets, events, stop, asked: () => asked, ended: () => ends };
}

test("a lost place or a cancellation drops the cached activity, but not for its host's cancellation", () => {
  const drops = (type) => [mayHideDetails(type, false), mayHideDetails(type, true)];
  assert.deepEqual(drops("activity.access_changed"), [true, true]);
  assert.deepEqual(drops("activity.cancelled"), [true, false]);
  assert.deepEqual(drops("activity.updated"), [false, false]);
  assert.deepEqual(drops("resumed"), [false, false]);
});

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  mock.method(Math, "random", () => 0);
});
afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

test("a connection says resumed, and each event arrives once", async () => {
  const { sockets, events } = setup();
  await settle();
  sockets[0].onopen();
  sockets[0].onmessage({ data: event("e1") });
  sockets[0].onmessage({ data: event("e1") });
  assert.deepEqual(events, [{ type: "resumed" }, { type: "chat.message_created", activityId: "a1", payload: { message_id: "m1" } }]);
});

test("frames this app does not know are ignored", async () => {
  const { sockets, events } = setup();
  await settle();
  sockets[0].onopen();
  for (const data of ["no json", "null", "[]", event("e2", { event_version: 2 }), event("e3", { event_type: "other" }), event(4), event("e5", { activity_id: 1 })])
    sockets[0].onmessage({ data });
  sockets[0].onmessage({});
  assert.deepEqual(events, [{ type: "resumed" }]);
});

test("a missing pong ends the connection, and a new one takes a new ticket", async () => {
  const { sockets } = setup((count) => `ticket-${count}`);
  await settle();
  sockets[0].onopen();
  mock.timers.tick(20_000);
  assert.deepEqual(sockets[0].sent, ["ping"]);
  sockets[0].onmessage({ data: '{"type":"pong"}' });
  mock.timers.tick(20_000);
  assert.equal(sockets[0].closed, false);
  mock.timers.tick(8_000);
  assert.equal(sockets[0].closed, true);
  mock.timers.tick(1_000);
  await settle();
  assert.deepEqual(sockets.map(({ ticket }) => ticket), ["ticket-1", "ticket-2"]);
});

test("without a ticket it asks again, waiting longer each time", async () => {
  const { sockets, asked } = setup((count) => (count < 3 ? null : "ticket"));
  await settle();
  assert.equal(asked(), 1);
  mock.timers.tick(1_000);
  await settle();
  assert.equal(asked(), 2);
  mock.timers.tick(1_000);
  await settle();
  assert.equal(asked(), 2);
  mock.timers.tick(1_000);
  await settle();
  assert.equal(asked(), 3);
  assert.equal(sockets.length, 1);
});

test("an error followed by a close reconnects once", async () => {
  const { sockets } = setup();
  await settle();
  const { onerror, onclose } = sockets[0];
  onerror();
  onclose();
  mock.timers.tick(60_000);
  await settle();
  assert.equal(sockets.length, 2);
});

test("the background closes the socket and the foreground opens a new one", async () => {
  const { realtime, sockets, events } = setup();
  await settle();
  sockets[0].onopen();
  realtime.setForeground(false);
  assert.equal(sockets[0].closed, true);
  sockets[0].onclose();
  sockets[0].onmessage({ data: event("late") });
  mock.timers.tick(60_000);
  await settle();
  assert.equal(sockets.length, 1);
  realtime.setForeground(true);
  await settle();
  sockets[1].onopen();
  assert.deepEqual(events, [{ type: "resumed" }, { type: "resumed" }]);
});

test("the last listener to leave closes the socket, also while a ticket is on its way", async () => {
  const { sockets, stop } = setup();
  stop();
  await settle();
  assert.equal(sockets.length, 0);
  const second = setup();
  await settle();
  second.stop();
  assert.equal(second.sockets[0].closed, true);
  mock.timers.tick(60_000);
  await settle();
  assert.equal(second.sockets.length, 1);
});

test("when the server is known to answer again, the wait before the next attempt ends", async () => {
  const { realtime, asked } = setup(() => null);
  await settle();
  for (const wait of [1_000, 2_000, 4_000]) {
    mock.timers.tick(wait);
    await settle();
  }
  assert.equal(asked(), 4);
  realtime.retryNow();
  await settle();
  assert.equal(asked(), 5);
  // Back to the short wait, with one timer only.
  mock.timers.tick(1_000);
  await settle();
  assert.equal(asked(), 6);
});

test("retry now does nothing while connected or stopped", async () => {
  const { realtime, sockets, stop, asked } = setup();
  await settle();
  sockets[0].onopen();
  realtime.retryNow();
  stop();
  realtime.retryNow();
  await settle();
  assert.equal(asked(), 1);
});

test("a socket closed because the login ended is not opened again, and says so once", async () => {
  const { sockets, ended, asked } = setup();
  await settle();
  sockets[0].onopen();
  sockets[0].onclose({ code: 1008 });
  sockets[0].onclose({ code: 1008 });
  mock.timers.tick(120_000);
  await settle();
  assert.equal(ended(), 1);
  assert.equal(asked(), 1);
});

test("other closes, and an old socket's 1008, only reconnect", async () => {
  const { sockets, ended } = setup();
  await settle();
  sockets[0].onopen();
  sockets[0].onclose({ code: 1013 });
  sockets[0].onclose({ code: 1008 });
  mock.timers.tick(1_000);
  await settle();
  assert.equal(sockets.length, 2);
  assert.equal(ended(), 0);
});

test("a ticket refused because the login is gone is not asked for again", async () => {
  const { sockets, asked } = setup(() => {
    throw new SessionRequired();
  });
  await settle();
  mock.timers.tick(120_000);
  await settle();
  assert.equal(asked(), 1);
  assert.equal(sockets.length, 0);
});
