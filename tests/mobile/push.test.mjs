// Phone push (A1.21): the rules of push.ts against a phone, Expo and a server that behave as the real ones do. Expo's
// number stays the same for every account of an installed app, and works only while Google's number behind it does.
import assert from "node:assert/strict";
import { test } from "node:test";

import { createPush, opensNotifications } from "../../frontend/mobile/src/l4-features/notifications/push.ts";

const EXPO = "ExponentPushToken[this-phone]";
const tick = () => new Promise((resolve) => setImmediate(resolve));

/** What outlives the app: the phone's storage, Google's and Expo's side, and our server. */
function world() {
  return {
    online: true,
    permission: { granted: true, canAskAgain: true },
    answer: { granted: true, canAskAgain: true },
    asked: 0,
    memory: {},
    registration: null,
    /** Google's number of the phone, and the one Expo sends to. */
    google: null,
    expo: null,
    auto: false,
    numbers: 0,
    token: EXPO,
    devices: [],
    log: [],
  };
}

function start(at, { user = () => null, parts = {} } = {}) {
  const online = () => {
    if (!at.online) throw new Error("offline");
  };
  const status = [];
  let time = 0;
  const push = createPush({
    phone: {
      permission: async () => at.permission,
      async ask() {
        at.asked++;
        return (at.permission = at.answer);
      },
      async token() {
        online();
        at.google ??= `google-${++at.numbers}`;
        at.expo = at.google;
        at.auto = true;
        at.log.push("token");
        return at.token;
      },
      async turnOff() {
        at.auto = false;
        at.log.push("auto off");
        online();
        at.google = null;
        at.log.push("number off");
      },
      ...parts.phone,
    },
    server: {
      async register(token) {
        online();
        const owner = user();
        const known = at.devices.find((device) => device.token === token);
        at.log.push(`register ${owner}`);
        if (known && known.owner !== owner && !known.revoked) return "taken";
        if (known) return Object.assign(known, { owner, revoked: false });
        const device = { id: `device-${at.devices.length + 1}`, token, owner, revoked: false };
        at.devices.push(device);
        return device;
      },
      async revoke(id) {
        online();
        at.devices.find((device) => device.id === id).revoked = true;
      },
      ...parts.server,
    },
    memory: { read: async () => ({ ...at.memory }), write: async (memory) => void (at.memory = JSON.parse(JSON.stringify(memory))) },
    registration: {
      read: async () => at.registration,
      write: async (saved) => void (at.registration = saved),
      clear: async () => void (at.registration = null),
      ...parts.registration,
    },
    report: (next, canAskAgain) => status.push(canAskAgain === undefined ? next : `${next} ${canAskAgain}`),
    now: () => time,
  });
  return { push, status, last: () => status.at(-1), later: (ms) => (time += ms) };
}

/** Whether a push that the server sends to `owner` reaches this phone. */
const reaches = (at, owner) => at.devices.some((device) => device.owner === owner && !device.revoked) && at.google !== null && at.expo === at.google;

test("a signed-in phone is registered without a question when Android allows it", async () => {
  const at = world();
  const app = start(at, { user: () => "A" });
  await app.push.follow("A");
  assert.equal(app.last(), "on");
  assert.equal(at.asked, 0);
  assert.deepEqual(at.registration, { userId: "A", deviceId: "device-1" });
  assert.ok(reaches(at, "A"));
});

test("each start confirms the registration, and a new number replaces the old one on the server", async () => {
  const at = world();
  await start(at, { user: () => "A" }).push.follow("A");
  await start(at, { user: () => "A" }).push.follow("A");
  assert.equal(at.devices.length, 1);
  at.token = "ExponentPushToken[another]";
  await start(at, { user: () => "A" }).push.follow("A");
  assert.deepEqual(at.devices.map(({ id, revoked }) => [id, revoked]), [["device-1", true], ["device-2", false]]);
  assert.equal(at.registration.deviceId, "device-2");
});

test("signing out ends the registration on the server and the number on the phone", async () => {
  const at = world();
  const app = start(at, { user: () => "A" });
  await app.push.follow("A");
  assert.equal(await app.push.signOut("A"), true);
  await app.push.follow(null);
  assert.equal(at.devices[0].revoked, true);
  assert.equal(at.google, null);
  assert.equal(at.registration, null);
  assert.deepEqual(at.memory, {});
  assert.ok(at.log.indexOf("auto off") < at.log.indexOf("number off"));
});

test("A signs out without a network and B signs in on the same phone: B gets none of A's push", async () => {
  const at = world();
  let user = "A";
  const app = start(at, { user: () => user });
  await app.push.follow("A");
  at.online = false;
  assert.equal(await app.push.signOut("A"), false);
  // The session's own storage forgets the registration (auth/session.ts).
  at.registration = null;
  await app.push.follow(null);
  // The server still sends to A's phone, and Expo must not be given a new address when the app loads again.
  assert.equal(at.devices[0].revoked, false);
  assert.equal(at.auto, false);
  assert.equal(at.memory.live, "");

  at.online = true;
  at.log.length = 0;
  user = "B";
  await app.push.follow("B");
  assert.deepEqual(at.log, ["auto off", "number off", "token", "register B", "auto off", "number off"]);
  assert.equal(app.last(), "taken");
  assert.equal(reaches(at, "A"), false);
  assert.equal(at.registration, null);

  // Coming back to the app does not try again by itself: each try makes the number work for a moment.
  at.log.length = 0;
  await app.push.wake();
  assert.deepEqual(at.log, []);

  // Once the server has let go of A's phone, B can turn it on.
  at.devices[0].revoked = true;
  assert.equal(await app.push.turnOn("B"), true);
  assert.equal(app.last(), "on");
  assert.ok(reaches(at, "B"));
  assert.equal(reaches(at, "A"), false);
});

test("the number that could not be turned off is turned off at the next start, before anyone registers", async () => {
  for (const next of [null, "A", "B"]) {
    const at = world();
    const app = start(at, { user: () => "A" });
    await app.push.follow("A");
    at.online = false;
    await app.push.signOut("A");
    await app.push.follow(null);
    at.online = true;
    at.log.length = 0;
    await start(at, { user: () => next }).push.follow(next);
    assert.deepEqual(at.log.slice(0, 2), ["auto off", "number off"], String(next));
    if (next !== "A") assert.equal(reaches(at, "A"), false, String(next));
  }
});

test("while the number cannot be turned off, nobody else is registered; the connection's return does both", async () => {
  const at = world();
  let user = "A";
  let stuck = true;
  const turnOff = async () => {
    if (stuck) throw new Error("no answer");
    at.google = null;
  };
  const app = start(at, { user: () => user, parts: { phone: { turnOff } } });
  await app.push.follow("A");
  await app.push.signOut("A");
  user = "B";
  at.log.length = 0;
  await app.push.follow("B");
  assert.deepEqual(at.log, []);
  assert.equal(app.last(), "failed");
  // Also not when B asks for it.
  await assert.rejects(app.push.turnOn("B"));
  assert.deepEqual(at.log, []);
  stuck = false;
  await app.push.wake();
  assert.equal(app.last(), "on");
  assert.equal(at.registration.userId, "B");
});

test("a conflict that could not be cleaned up is cleaned up when the connection is back", async () => {
  const at = world();
  at.devices.push({ id: "device-1", token: EXPO, owner: "A", revoked: false });
  let stuck = true;
  const turnOff = async () => {
    if (stuck) throw new Error("no answer");
    at.google = null;
  };
  const app = start(at, { user: () => "B", parts: { phone: { turnOff } } });
  await app.push.follow("B");
  assert.equal(app.last(), "taken");
  assert.ok(reaches(at, "A"));
  stuck = false;
  await app.push.wake();
  assert.equal(reaches(at, "A"), false);
  assert.equal(app.last(), "taken");
  await assert.rejects(app.push.turnOn("B"), { key: "app:push.taken" });
  assert.equal(reaches(at, "A"), false);
});

test("a lost login or a deleted account turns the number off without a sign-out", async () => {
  const at = world();
  await start(at, { user: () => "A" }).push.follow("A");
  // The session's own storage forgets the registration (auth/session.ts).
  at.registration = null;
  await start(at).push.follow(null);
  assert.equal(at.google, null);
});

test("an app that is closed while it registers still knows what to turn off", async () => {
  const at = world();
  // Google and Expo have the number, and the app never hears of it.
  const token = () => new Promise(() => (at.google = at.expo = "google-1"));
  void start(at, { user: () => "A", parts: { phone: { token } } }).push.follow("A");
  await tick();
  assert.equal(at.google, "google-1");
  await start(at).push.follow(null);
  assert.equal(at.google, null);
});

test("a registration that ends after the sign-out is not kept", async () => {
  const at = world();
  let answer;
  const register = () => new Promise((resolve) => (answer = resolve));
  const app = start(at, { user: () => "A", parts: { server: { register } } });
  const following = app.push.follow("A");
  await tick();
  const leaving = app.push.signOut("A");
  answer({ id: "device-1" });
  await Promise.all([following, leaving]);
  await app.push.follow(null);
  assert.equal(at.registration, null);
  assert.equal(at.google, null);
});

test("signing out waits for push at most ten seconds", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const at = world();
  const app = start(at, { user: () => "A", parts: { phone: { token: () => new Promise(() => undefined) } } });
  void app.push.follow("A");
  await tick();
  let left;
  void app.push.signOut("A").then((told) => (left = told));
  await tick();
  assert.equal(left, undefined);
  t.mock.timers.tick(10_000);
  await tick();
  await tick();
  assert.equal(left, false);
});

test("a refusal is not asked about again, and the phone's settings are noticed on the way back", async () => {
  const at = world();
  at.permission = { granted: false, canAskAgain: true };
  const app = start(at, { user: () => "A" });
  await app.push.follow("A");
  assert.equal(app.last(), "blocked true");
  at.answer = { granted: false, canAskAgain: false };
  assert.equal(await app.push.turnOn("A"), false);
  assert.equal(app.last(), "blocked false");
  for (let starts = 0; starts < 3; starts++) await start(at, { user: () => "A" }).push.follow("A");
  await app.push.wake();
  assert.equal(at.asked, 1);
  assert.deepEqual(at.devices, []);

  at.permission = { granted: true, canAskAgain: true };
  await app.push.wake();
  assert.equal(app.last(), "on");
  at.permission = { granted: false, canAskAgain: false };
  await app.push.wake();
  assert.equal(app.last(), "blocked false");
});

test("our own question comes once per phone, and never when Android would not ask", async () => {
  const at = world();
  assert.equal(await start(at).push.mayOffer(), false);
  at.permission = { granted: false, canAskAgain: true };
  const app = start(at, { user: () => "A" });
  await app.push.follow("A");
  assert.equal(await app.push.mayOffer(), true);
  assert.equal(await app.push.mayOffer(), false);
  await app.push.signOut("A");
  const next = start(at, { user: () => "B" });
  await next.push.follow("B");
  assert.equal(await next.push.mayOffer(), false);

  for (const permission of [{ granted: true, canAskAgain: true }, { granted: false, canAskAgain: false }]) {
    const other = { ...world(), permission };
    const phone = start(other, { user: () => "A" });
    await phone.push.follow("A");
    assert.equal(await phone.push.mayOffer(), false);
    assert.equal(other.memory.asked, undefined);
  }
});

test("coming back confirms a registration again only after a day", async () => {
  const at = world();
  const app = start(at, { user: () => "A" });
  await app.push.follow("A");
  at.log.length = 0;
  await app.push.wake();
  assert.deepEqual(at.log, []);
  app.later(24 * 3_600_000);
  await app.push.wake();
  assert.deepEqual(at.log, ["token", "register A"]);
});

test("a registration that cannot be saved is taken back, and says so", async () => {
  const at = world();
  const write = () => Promise.reject(new Error("full"));
  const app = start(at, { user: () => "A", parts: { registration: { write } } });
  await app.push.follow("A");
  assert.equal(app.last(), "failed");
  assert.equal(at.devices[0].revoked, true);
  await assert.rejects(app.push.turnOn("A"), { key: "notifications:push.saveFailed" });
});

test("a push is shown while someone may be signed in", async () => {
  const at = world();
  const app = start(at, { user: () => "A" });
  assert.equal(app.push.maybeSignedIn(), true);
  await app.push.follow("A");
  assert.equal(app.push.maybeSignedIn(), true);
  await app.push.signOut("A");
  assert.equal(app.push.maybeSignedIn(), false);
});

test("only the payload the server sends opens the notifications page", () => {
  assert.equal(opensNotifications({ open: "notifications" }), true);
  for (const data of [undefined, null, "notifications", {}, { open: "https://example.com" }, { url: "/settings" }]) assert.equal(opensNotifications(data), false);
});
