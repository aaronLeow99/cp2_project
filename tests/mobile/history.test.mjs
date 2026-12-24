// History (A1.07): the months, what counts as joined, and the draft "Host again" starts from.
import assert from "node:assert/strict";
import { test } from "node:test";

import { EMPTY_VALUES } from "../../frontend/mobile/src/l4-features/create/draft.ts";
import { templateValues } from "../../frontend/mobile/src/l4-features/create/template.ts";
import { byMonth, isAskedFor, participated } from "../../frontend/mobile/src/l4-features/history/months.ts";

test("rows are grouped by their month in Malaysia, in the order given", () => {
  const rows = [{ starts_at: "2026-12-31T16:30:00Z" }, { starts_at: "2026-12-31T15:30:00Z" }, { starts_at: "2026-12-01T00:00:00Z" }];
  assert.deepEqual(byMonth(rows).map(({ month, rows: grouped }) => [month, grouped.length]), [["2027-01", 1], ["2026-12", 2]]);
});

test("Joined lists what is over or cancelled, without the hosted ones", () => {
  const now = Date.parse("2027-01-08T10:00:00Z");
  const row = (outcome, ends_at, status = "completed") => ({ outcome, ends_at, status });
  const past = "2027-01-07T10:00:00Z";
  const future = "2027-01-09T10:00:00Z";
  const rows = [row("attended", past), row("unknown", past), row("hosted", past), row("going", future, "published"), row("cancelled", future, "cancelled")];
  assert.deepEqual(participated(rows, false, now).map(({ outcome }) => outcome), ["attended", "unknown", "cancelled"]);
  assert.deepEqual(participated(rows, true, now).map(({ outcome }) => outcome), ["attended"]);
});

test("Join again waits and fails on the row that was asked for, also after the list was read again", () => {
  const asked = { activity_id: "a1", title: "Badminton" };
  const readAgain = [{ activity_id: "a1", title: "Badminton" }, { activity_id: "a2", title: "Badminton" }];
  assert.deepEqual(readAgain.map((row) => isAskedFor(asked, row)), [true, false]);
  assert.deepEqual(readAgain.map((row) => isAskedFor(undefined, row)), [false, false]);
});

const activity = { title: "Badminton", description: null, category_id: "cat", visibility: "unlisted", starts_at: "2026-01-01T00:00:00Z", max_players: 4, fee_minor_units: 500 };

test("Host again keeps the idea and nothing that belongs to the old date or its guests", () => {
  assert.deepEqual(templateValues(activity, true, undefined), { ...EMPTY_VALUES, title: "Badminton", category_id: "cat", visibility: "unlisted" });
});

test("a retired category is left open; the host's saved place comes along", () => {
  const values = templateValues(activity, false, { id: "v1", area_id: "area", name: "Court 1", address: "Jalan 1" });
  assert.equal(values.category_id, "");
  assert.deepEqual([values.venue_id, values.area_id, values.venue, values.address], ["v1", "area", "Court 1", "Jalan 1"]);
  assert.deepEqual([values.date, values.start, values.end], ["", "", ""]);
});
