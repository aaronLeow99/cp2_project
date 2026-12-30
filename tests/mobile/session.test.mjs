import assert from "node:assert/strict";
import { test } from "node:test";
import { createMobileSession } from "../../frontend/mobile/src/l4-features/auth/controller.ts";

const expired = { accessToken: "expired-access", refreshToken: "valid-refresh" };
const replacement = { accessToken: "fresh-access", refreshToken: "rotated-refresh" };
const profile = { display_name: "Mobile Test" };

function fixture(handlers = {}) {
  let saved = expired;
  let device = "test-device";
  let losses = 0;
  const revoked = [];
  const storage = {
    async read() { return saved; },
    async write(tokens) { saved = tokens; },
    async clear() { saved = null; device = null; },
    ...handlers.storage,
  };
  const transport = {
    async profile(token) { return token === replacement.accessToken ? profile : null; },
    async signIn() { return replacement; },
    async refresh() { return replacement; },
    async signOut(token) { revoked.push(token); },
    ...handlers.transport,
  };
  return {
    session: createMobileSession(storage, transport, () => losses++),
    lost: () => losses,
    state: () => ({ saved, device, revoked }),
  };
}

test("concurrent restores rotate once and persist the replacement pair", async () => {
  let refreshes = 0;
  const { session, state } = fixture({ transport: {
    async refresh(token) {
      assert.equal(token, expired.refreshToken);
      refreshes++;
      return replacement;
    },
  } });
  const first = session.restore();
  assert.equal(first, session.restore());
  assert.deepEqual(await first, profile);
  assert.deepEqual(await session.restore(), profile);
  assert.equal(refreshes, 1);
  assert.deepEqual(state().saved, replacement);
});

test("a rejected refresh clears both the session and local push token", async () => {
  const { session, state } = fixture({ transport: { async refresh() { return null; } } });
  assert.equal(await session.restore(), null);
  assert.deepEqual(state(), { saved: null, device: null, revoked: [] });
});

test("a connection failure preserves credentials for a later restore", async () => {
  let refreshes = 0;
  const { session, state } = fixture({ transport: {
    async refresh() {
      if (++refreshes === 1) throw new Error("Server unavailable");
      return replacement;
    },
  } });
  await assert.rejects(session.restore(), /Server unavailable/);
  assert.deepEqual(state().saved, expired);
  assert.deepEqual(await session.restore(), profile);
});

test("logout waits for rotation and revokes the new refresh token", async () => {
  let finishRotation;
  const rotation = new Promise((resolve) => { finishRotation = resolve; });
  const { session, state } = fixture({ transport: { refresh: () => rotation } });
  const restoring = session.restore();
  const leaving = session.signOut();
  finishRotation(replacement);
  await restoring;
  assert.equal(await leaving, true);
  assert.deepEqual(state(), { saved: null, device: null, revoked: [replacement.refreshToken] });
  assert.equal(await session.restore(), null);
});

test("logout clears local entries even if server revocation fails", async () => {
  const { session, state } = fixture({ transport: {
    async signOut() { throw new Error("Offline"); },
  } });
  assert.equal(await session.signOut(), false);
  assert.deepEqual(state(), { saved: null, device: null, revoked: [] });
});

test("a storage error after rotation revokes the replacement and clears old entries", async () => {
  const { session, state } = fixture({ storage: {
    async write() { throw new Error("Storage unavailable"); },
  } });
  await assert.rejects(session.restore(), { name: "AppError", key: "errors:session.saveFailed" });
  assert.deepEqual(state(), { saved: null, device: null, revoked: [replacement.refreshToken] });
});

test("parallel activity reads retry with the same single-flight bearer refresh", async () => {
  let refreshes = 0;
  const { session } = fixture({ transport: { async refresh() { refreshes++; return replacement; } } });
  const calls = [];
  async function send(token) {
    calls.push(token);
    return { response: new Response(null, { status: token === expired.accessToken ? 401 : 200 }) };
  }

  const results = await Promise.all([session.withAccessToken(send), session.withAccessToken(send)]);
  assert.deepEqual(results.map(({ response }) => response.status), [200, 200]);
  assert.deepEqual(calls, [expired.accessToken, expired.accessToken, replacement.accessToken, replacement.accessToken]);
  assert.equal(refreshes, 1);
});

test("activity reads reject a reply received after logout", async () => {
  const { session } = fixture();
  let finish;
  let started;
  const ready = new Promise((resolve) => { started = resolve; });
  const response = new Promise((resolve) => { finish = resolve; });
  const fetching = session.withAccessToken(() => { started(); return response; });
  await ready;
  await session.signOut();
  finish({ response: new Response() });
  await assert.rejects(fetching, { name: "SessionRequired", key: "errors:session.required" });
});

test("a socket ticket request gets both tokens, and the new pair after a 401", async () => {
  const { session } = fixture();
  const seen = [];
  await session.withSession(async (tokens) => {
    seen.push(tokens);
    return { response: { status: tokens.accessToken === replacement.accessToken ? 201 : 401 } };
  });
  assert.deepEqual(seen, [expired, replacement]);
});

test("a login the server refuses is reported once, and its tokens are gone", async () => {
  const { session, state, lost } = fixture({ transport: { async refresh() { return null; } } });
  const refused = async () => ({ response: new Response(null, { status: 401 }) });
  const results = await Promise.allSettled([session.withAccessToken(refused), session.withSession(refused)]);
  assert.deepEqual(results.map(({ reason }) => reason.name), ["SessionRequired", "SessionRequired"]);
  assert.equal(lost(), 1);
  await session.restore();
  assert.equal(state().saved, null);
});

test("a 401 that new tokens do not cure ends the login too", async () => {
  const { session, state, lost } = fixture();
  await assert.rejects(session.withAccessToken(async () => ({ response: new Response(null, { status: 401 }) })), { name: "SessionRequired" });
  assert.equal(lost(), 1);
  await session.restore();
  assert.equal(state().saved, null);
});

test("no connection does not end the login", async () => {
  const { session, state, lost } = fixture({ transport: { async profile() { throw new Error("offline"); } } });
  await assert.rejects(session.withAccessToken(async () => ({ response: new Response(null, { status: 401 }) })), /offline/);
  assert.equal(lost(), 0);
  assert.deepEqual(state().saved, expired);
});

const answered = (status) => ({ response: { status, ok: status < 300 } });

test("a deleted account leaves no login and no push registration, and is not a lost login", async () => {
  const { session, state, lost } = fixture();
  const version = session.version();
  assert.equal((await session.deleteAccount(async () => answered(204))).response.status, 204);
  // The server ended every login itself: there is nothing to revoke.
  assert.deepEqual(state(), { saved: null, device: null, revoked: [] });
  assert.equal(lost(), 0);
  assert.notEqual(session.version(), version);
  assert.equal(await session.restore(), null);
});

test("the account counts as deleted when the login ends before the answer is here", async () => {
  const { session, state, lost } = fixture();
  const answer = await session.deleteAccount(async () => {
    // The server closes the live connection as soon as the account is gone.
    session.end(session.version());
    return answered(204);
  });
  assert.equal(answer.response.status, 204);
  await session.restore();
  assert.deepEqual([state().saved, state().device, lost()], [null, null, 1]);
});

test("a refused deletion keeps the login and the push registration", async () => {
  for (const status of [409, 422, 429, 503]) {
    const { session, state, lost } = fixture();
    assert.equal((await session.deleteAccount(async () => answered(status))).response.status, status);
    assert.deepEqual([state().saved, state().device, lost()], [expired, "test-device", 0]);
  }
});

test("a deletion without an answer says so and keeps the login", async () => {
  const { session, state } = fixture();
  await assert.rejects(session.deleteAccount(async () => { throw new Error("Offline"); }), /Offline/);
  assert.deepEqual([state().saved, state().device], [expired, "test-device"]);
});

test("a deletion with an old token is sent again with a new one", async () => {
  const { session, state } = fixture();
  const sent = [];
  await session.deleteAccount(async (token) => {
    sent.push(token);
    return answered(token === replacement.accessToken ? 204 : 401);
  });
  assert.deepEqual(sent, [expired.accessToken, replacement.accessToken]);
  assert.equal(state().saved, null);
});

test("an account is deleted even if its tokens cannot be removed", async () => {
  const { session } = fixture({ storage: { async clear() { throw new Error("Keystore"); } } });
  assert.equal((await session.deleteAccount(async () => answered(204))).response.status, 204);
});

test("a login that ended while it was being checked is not signed in again", async () => {
  let answer;
  const { session, state, lost } = fixture({ transport: { profile: () => new Promise((resolve) => { answer = resolve; }) } });
  const checking = session.restore();
  await new Promise((resolve) => setImmediate(resolve));
  session.end(session.version());
  answer(profile);
  assert.equal(await checking, null);
  assert.equal(await session.restore(), null);
  assert.equal(state().saved, null);
  assert.equal(lost(), 1);
});

test("news of an older login leaves a newer one alone", async () => {
  const { session, state, lost } = fixture();
  const old = session.version();
  await session.signOut();
  await session.signIn({ identifier: "a", password: "b" });
  session.end(old);
  await session.restore();
  assert.equal(lost(), 0);
  assert.deepEqual(state().saved, replacement);
});
