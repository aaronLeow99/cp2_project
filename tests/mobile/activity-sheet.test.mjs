// The sheet over Home and Explore: what it shows, and what stays of it afterwards. The cards, the offer
// popup and the view timer of For You all read this one state.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { openActivitySheet, useActivitySheet } from "../../frontend/mobile/src/l4-features/discovery/activity-sheet.ts";
import { attributionFrom, openedFrom } from "../../frontend/mobile/src/l4-features/rsvp/attribution.ts";

const state = () => useActivitySheet.getState();
const activity = (id) => ({ id, title: `Activity ${id}` });

beforeEach(() => state().reset());

test("a card opens the sheet with what the list already has, and where it was", () => {
  openActivitySheet(activity("a"), openedFrom("for_you", "impression"));
  assert.equal(state().open, true);
  assert.equal(state().shown.activity.title, "Activity a");
  // A join from the sheet is counted like one from the page (ADR 0014).
  assert.deepEqual(attributionFrom(state().shown.from), { source: "for_you", impressionId: "impression" });
});

test("a closed sheet keeps its activity while it slides away", () => {
  openActivitySheet(activity("a"), openedFrom("explore"));
  state().close();
  assert.equal(state().open, false);
  assert.equal(state().shown.activity.id, "a");
});

test("each opening starts fresh, also for the same activity", () => {
  openActivitySheet(activity("a"), openedFrom("explore"));
  const first = state().shown.opened;
  state().close();
  openActivitySheet(activity("a"), openedFrom("search"));
  assert.notEqual(state().shown.opened, first);
  assert.deepEqual(attributionFrom(state().shown.from), { source: "search", impressionId: null });
});
