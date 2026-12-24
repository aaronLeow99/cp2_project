import assert from "node:assert/strict";
import { test } from "node:test";
import { createMobileSession } from "../../frontend/mobile/src/l4-features/auth/controller.ts";

const expired = { accessToken: "expired-access", refreshToken: "valid-refresh" };
const replacement = { accessToken: "fresh-access", refreshToken: "rotated-refresh" };
const profile = { display_name: "Mobile Test" };

function fixture(handlers = {}) {
  let saved = expired;
  let device = "test-device";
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
    session: createMobileSession(storage, transport),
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
