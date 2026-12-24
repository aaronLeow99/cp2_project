// The activity rules and the join attribution are copies of the web's: both files answer the same.
import assert from "node:assert/strict";
import { test } from "node:test";

import * as app from "../../frontend/mobile/src/lib/activity-facts.ts";
import { clock } from "../../frontend/mobile/src/lib/clock.ts";
import { attributionFrom, openedFrom } from "../../frontend/mobile/src/l4-features/rsvp/attribution.ts";
import * as webAttribution from "../../frontend/web/src/features/rsvp/attribution.ts";

const base = {
  status: "published",
  starts_at: "2027-01-02T12:00:00Z",
  ends_at: "2027-01-02T14:00:00Z",
  min_players: 4,
  max_players: 8,
  waitlist_capacity: 2,
  confirmed_count: 3,
  waitlist_count: 0,
};

test("seats, minimum and progress", () => {
  assert.equal(app.seatsLeft(base), 5);
  assert.equal(app.seatsLeft({ ...base, confirmed_count: 9 }), 0);
  assert.equal(app.isFull({ ...base, confirmed_count: 8 }), true);
  assert.equal(app.moreNeeded(base), 1);
  assert.equal(app.seatShare(base), 38);
  assert.equal(app.seatShare({ ...base, confirmed_count: 20 }), 100);
});

test("times are half-open, and a cancelled activity stays cancelled", () => {
  assert.equal(app.phase(base, new Date("2027-01-02T11:59:59Z")), "upcoming");
  assert.equal(app.phase(base, new Date("2027-01-02T12:00:00Z")), "started");
  assert.equal(app.phase(base, new Date("2027-01-02T14:00:00Z")), "ended");
  assert.equal(app.phase({ ...base, status: "cancelled" }, new Date("2027-01-02T15:00:00Z")), "cancelled");
});

test("a different level is only a note, and All levels fits everyone", () => {
  assert.equal(app.levelMismatch("advanced", "beginner"), true);
  assert.equal(app.levelMismatch("beginner", "beginner"), false);
  assert.equal(app.levelMismatch("all_levels", "advanced"), false);
  assert.equal(app.levelMismatch("advanced", null), false);
});

test("the offer countdown shows hours only when there are any", () => {
  assert.equal(clock(3_849_000), "1:04:09");
  assert.equal(clock(249_000), "4:09");
  assert.equal(clock(-5), "0:00");
});

test("join attribution is the web's: an impression id only with For You, anything odd is other", () => {
  const states = [
    openedFrom("for_you", "imp-1"),
    openedFrom("explore"),
    { id: "a", source: "search", impressionId: "imp-1" },
    { source: "somewhere" },
    { id: "a" },
    null,
    "for_you",
  ];
  for (const state of states) assert.deepEqual(attributionFrom(state), webAttribution.attributionFrom(state));
  assert.deepEqual(attributionFrom(states[0]), { source: "for_you", impressionId: "imp-1" });
  assert.deepEqual(attributionFrom(states[2]), { source: "search", impressionId: null });
});
