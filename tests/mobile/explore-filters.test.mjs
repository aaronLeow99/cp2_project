// The web's explore-filters test cases (frontend/web/src/features/activities/explore-filters.test.ts)
// run against the mobile copy. The URL-parameter cases do not apply: the app keeps filters in state.
// The requests are the App's own: always in the saved browse region, and never with an area, which the
// API refuses beside it (ADR 0027).
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  addDays,
  dayStart,
  parseDay,
  presetDays,
  presetOf,
  readSearchTerm,
  toActivityFilters,
  today,
} from "../../frontend/mobile/src/l4-features/discovery/explore-filters.ts";

// Kuala Lumpur is UTC+8 with no daylight saving: 00:00 there is 16:00 UTC the day before.
const kl = (local) => new Date(`${local}+08:00`);

test("only real calendar days parse", () => {
  assert.equal(parseDay("2026-12-19"), "2026-12-19");
  assert.equal(parseDay("2028-02-29"), "2028-02-29");
  for (const value of ["2026-02-30", "2026-13-01", "2026-1-01", "19-12-2026", "", null]) {
    assert.equal(parseDay(value), null, String(value));
  }
});

test("days add across months and years", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2027-03-01", -1), "2027-02-28");
});

test("today is taken in Kuala Lumpur, not in UTC or the phone's zone", () => {
  assert.equal(today(kl("2026-12-18T23:59:59")), "2026-12-18");
  assert.equal(today(kl("2026-12-19T00:00:00")), "2026-12-19");
  assert.equal(today(new Date("2026-12-18T17:00:00Z")), "2026-12-19");
});

test("a day starts at 00:00 Kuala Lumpur time", () => {
  assert.equal(dayStart("2026-12-19"), "2026-12-18T16:00:00.000Z");
});

test("presets cover today, and today plus the next 6 days", () => {
  const now = kl("2026-12-28T10:00:00");
  assert.equal(presetDays("any", now), null);
  assert.deepEqual(presetDays("today", now), { from: "2026-12-28", to: "2026-12-28" });
  assert.deepEqual(presetDays("week", now), { from: "2026-12-28", to: "2027-01-03" });
});

for (const [name, local, from, to] of [
  ["Monday 00:00", "2026-12-14T00:00:00", "2026-12-19", "2026-12-20"],
  ["Friday 23:59", "2026-12-18T23:59:59", "2026-12-19", "2026-12-20"],
  ["Saturday 00:00", "2026-12-19T00:00:00", "2026-12-19", "2026-12-20"],
  ["Saturday 23:59", "2026-12-19T23:59:59", "2026-12-19", "2026-12-20"],
  ["Sunday 00:00", "2026-12-20T00:00:00", "2026-12-20", "2026-12-20"],
  ["Sunday 23:59", "2026-12-20T23:59:59", "2026-12-20", "2026-12-20"],
  ["the next Monday 00:00", "2026-12-21T00:00:00", "2026-12-26", "2026-12-27"],
]) {
  test(`this weekend on ${name} runs ${from} to ${to}`, () => {
    assert.deepEqual(presetDays("weekend", kl(local)), { from, to });
  });
}

test("a preset is named when the days match it, and not for other days", () => {
  const friday = kl("2026-12-18T12:00:00");
  assert.equal(presetOf(null, null, friday), "any");
  assert.equal(presetOf("2026-12-19", "2026-12-20", friday), "weekend");
  assert.equal(presetOf("2026-12-18", "2026-12-24", friday), "week");
  assert.equal(presetOf("2026-12-12", "2026-12-13", friday), null);
});

test("the days are sent as a half-open Kuala Lumpur range ending after Sunday 23:59", () => {
  assert.deepEqual(
    toActivityFilters({
      categoryId: "cat-badminton",
      from: "2026-12-19",
      to: "2026-12-20",
      price: "paid",
    }),
    {
      browse: true,
      category_id: "cat-badminton",
      price: "paid",
      from_at: "2026-12-18T16:00:00.000Z",
      until_at: "2026-12-20T16:00:00.000Z",
    },
  );
});

test("All, any time and any price send only the browse region", () => {
  assert.deepEqual(toActivityFilters({ from: null, to: null, price: null }), { browse: true });
});

test("a search term is trimmed and limited to 2 to 80 characters", () => {
  assert.equal(readSearchTerm("   ").state, "none");
  assert.equal(readSearchTerm(" a ").state, "short");
  assert.deepEqual(readSearchTerm(" ab "), { term: "ab", state: "ok" });
  assert.equal(readSearchTerm("x".repeat(80)).state, "ok");
  assert.equal(readSearchTerm("x".repeat(81)).state, "long");
});
