// The web's useViewerRole test cases (frontend/web/src/features/activities/hooks/useViewerRole.test.ts)
// run against the mobile copy.
import assert from "node:assert/strict";
import { test } from "node:test";

import { blockedText } from "../../frontend/mobile/src/l4-features/rsvp/blocked.ts";
import { viewerOf } from "../../frontend/mobile/src/lib/viewer.ts";

const rsvp = (status, offer_expires_at = null) => ({
  id: "rsvp-1",
  status,
  version: 3,
  queued_at: "2026-12-18T02:00:00Z",
  offer_expires_at,
});

test("the server's role, actions and reason pass through", () => {
  assert.deepEqual(
    viewerOf({ viewer: { role: "host", actions: ["manage"], join_blocked: null, rsvp: rsvp("confirmed") } }),
    { role: { kind: "host" }, actions: ["manage"], joinBlocked: null, rsvp: rsvp("confirmed"), lastLevel: null },
  );
  const visitor = viewerOf({ viewer: { role: "visitor", actions: [], join_blocked: "level", rsvp: null } });
  assert.deepEqual(visitor.role, { kind: "visitor" });
  assert.deepEqual(visitor.actions, []);
  assert.equal(visitor.joinBlocked, "level");
});

test("an offer carries its deadline from the RSVP", () => {
  const viewer = viewerOf({
    viewer: {
      role: "offered",
      actions: ["accept_offer", "decline_offer"],
      join_blocked: null,
      rsvp: rsvp("offered", "2026-12-19T10:30:00Z"),
    },
  });
  assert.deepEqual(viewer.role, { kind: "offered", until: "2026-12-19T10:30:00Z" });
});

test("without a viewer (no session) is a visitor who may do nothing", () => {
  assert.deepEqual(viewerOf({ viewer: null }), {
    role: { kind: "visitor" },
    actions: [],
    joinBlocked: null,
    rsvp: null,
    lastLevel: null,
  });
});

test("the last level in the category pre-fills the level sheet", () => {
  const viewer = viewerOf({
    viewer: { role: "visitor", actions: ["join"], join_blocked: null, rsvp: null, last_level: "intermediate" },
  });
  assert.equal(viewer.lastLevel, "intermediate");
});

test("someone the host removed is told so, with the way on to other activities", () => {
  assert.deepEqual(blockedText("removed"), { title: "activity:manage.blocked", explore: true });
  const closed = { title: "activity:bar.closed", line: "activity:bar.closedLine", explore: true };
  assert.deepEqual([blockedText("started"), blockedText(null)], [closed, closed]);
  assert.equal(blockedText("full").explore, undefined);
});
