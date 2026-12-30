// The web's explore-filters test cases (frontend/web/src/features/activities/explore-filters.test.ts)
// run against the mobile copy. The URL-parameter cases do not apply: the app keeps filters in state, and
// a date by its name.
// The requests are the App's own: always in the saved browse region, and never with an area, which the
// API refuses beside it (ADR 0027).
import assert from "node:assert/strict";
import { test } from "node:test";

import { useExploreFilters } from "../../frontend/mobile/src/l4-features/discovery/browse-store.ts";
import {
  NO_FILTERS,
  addDays,
  choiceOf,
  chosenFilters,
  dayStart,
  daysOf,
  emptyAdvice,
  readSearchTerm,
  toActivityFilters,
  today,
  without,
} from "../../frontend/mobile/src/l4-features/discovery/explore-filters.ts";

// Kuala Lumpur is UTC+8 with no daylight saving: 00:00 there is 16:00 UTC the day before.
const kl = (local) => new Date(`${local}+08:00`);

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

test("a date covers today, tomorrow, today plus the next 6 days, or one day", () => {
  const now = kl("2026-12-28T10:00:00");
  assert.deepEqual(daysOf("today", now), { from: "2026-12-28", to: "2026-12-28" });
  assert.deepEqual(daysOf("tomorrow", now), { from: "2026-12-29", to: "2026-12-29" });
  assert.deepEqual(daysOf("week", now), { from: "2026-12-28", to: "2027-01-03" });
  assert.deepEqual(daysOf("2027-02-14", now), { from: "2027-02-14", to: "2027-02-14" });
});

test("today chosen before midnight is the new day after it", () => {
  assert.equal(daysOf("today", kl("2026-12-28T23:59:59")).from, "2026-12-28");
  assert.equal(daysOf("today", kl("2026-12-29T00:00:00")).from, "2026-12-29");
});

test("a day of the calendar has its name when it is today or tomorrow", () => {
  const now = kl("2026-12-28T10:00:00");
  assert.deepEqual(["2026-12-28", "2026-12-29", "2026-12-30"].map((day) => choiceOf(day, now)), ["today", "tomorrow", "2026-12-30"]);
});

test("the days are sent as a half-open Kuala Lumpur range that ends after the last day's 23:59", () => {
  const now = kl("2026-12-19T09:00:00");
  assert.deepEqual(toActivityFilters({ ...NO_FILTERS, date: "2026-12-19" }, {}, now), {
    browse: true,
    from_at: "2026-12-18T16:00:00.000Z",
    until_at: "2026-12-19T16:00:00.000Z",
  });
  assert.equal(toActivityFilters({ ...NO_FILTERS, date: "week" }, {}, now).until_at, "2026-12-25T16:00:00.000Z");
});

test("only what is chosen is sent, by the names the server uses", () => {
  const now = kl("2026-12-19T09:00:00");
  assert.deepEqual(toActivityFilters(NO_FILTERS, {}, now), { browse: true });
  assert.deepEqual(
    toActivityFilters(
      { ...NO_FILTERS, cat: "sports", level: "beginner", weekend: true, time: "morning", price: 2000, seats: 4 },
      { categoryId: "cat-sports", q: "doubles", sort: "seats_desc" },
      now,
    ),
    {
      browse: true,
      category_id: "cat-sports",
      q: "doubles",
      level: "beginner",
      weekend: true,
      time_of_day: "morning",
      max_fee_minor_units: 2000,
      min_seats_left: 4,
      sort: "seats_desc",
    },
  );
  assert.deepEqual(toActivityFilters({ ...NO_FILTERS, price: "free" }, {}, now), { browse: true, price: "free" });
});

test("the filters in use are named in the order of the pills, and one can be taken away", () => {
  const filters = { ...NO_FILTERS, price: 1000, weekend: true, cat: "sports", date: "today" };
  assert.deepEqual(chosenFilters(filters), ["cat", "date", "weekend", "price"]);
  assert.deepEqual(chosenFilters(NO_FILTERS), []);
  for (const key of chosenFilters(filters)) assert.deepEqual(chosenFilters(without(filters, key)), chosenFilters(filters).filter((one) => one !== key));
});

test("the list follows the search field after a pause in typing, and at once when it is emptied", (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const { setText, reset } = useExploreFilters.getState();
  const searched = () => useExploreFilters.getState().searched;
  setText("fu");
  context.mock.timers.tick(200);
  setText("futsal");
  assert.equal(useExploreFilters.getState().text, "futsal");
  context.mock.timers.tick(249);
  assert.equal(searched(), "");
  context.mock.timers.tick(1);
  assert.equal(searched(), "futsal");
  setText("");
  assert.equal(searched(), "");
  // Nothing typed before a reset comes back after it.
  setText("doubles");
  reset();
  context.mock.timers.tick(1000);
  assert.deepEqual([useExploreFilters.getState().text, searched()], ["", ""]);
});

test("Explore opened for a category forgets the last search, filters and order", (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const { setText, setSort, apply, showCategory } = useExploreFilters.getState();
  setText("doubles");
  setSort("fee_asc");
  apply({ level: "beginner", cat: "sports" });
  apply({ seats: 2 });
  assert.deepEqual(useExploreFilters.getState().filters, { ...NO_FILTERS, level: "beginner", cat: "sports", seats: 2 });
  showCategory("outdoors");
  context.mock.timers.tick(1000);
  const { text, searched, sort, filters } = useExploreFilters.getState();
  assert.deepEqual({ text, searched, sort, filters }, { text: "", searched: "", sort: "soonest", filters: { ...NO_FILTERS, cat: "outdoors" } });
});

test("an empty result says which filters to take away, the best first and at most three", () => {
  assert.deepEqual(emptyAdvice([2, 0, 9, 1, 4], false), { remove: [2, 4, 0] });
  // Those that are known already show while the others load.
  assert.deepEqual(emptyAdvice([undefined, 3], true), { remove: [1] });
  assert.equal(emptyAdvice([undefined, 0], true), "wait");
});

test("an empty result without such a filter: the region is empty, or several filters are the reason", () => {
  assert.equal(emptyAdvice([], false), "region");
  assert.equal(emptyAdvice([0], false), "region");
  assert.equal(emptyAdvice([0, 0], false), "several");
  // A count that failed claims nothing.
  assert.equal(emptyAdvice([undefined], false), "unknown");
  assert.equal(emptyAdvice([0, undefined], false), "unknown");
});

test("a search term is trimmed and limited to 2 to 80 characters", () => {
  assert.equal(readSearchTerm("   ").state, "none");
  assert.equal(readSearchTerm(" a ").state, "short");
  assert.deepEqual(readSearchTerm(" ab "), { term: "ab", state: "ok" });
  assert.equal(readSearchTerm("x".repeat(80)).state, "ok");
  assert.equal(readSearchTerm("x".repeat(81)).state, "long");
});
