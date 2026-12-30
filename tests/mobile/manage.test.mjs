// The host's tools (A1.04): an edit sends only what changed, and the time limits of each tool.
import assert from "node:assert/strict";
import { test } from "node:test";

import { valuesFor } from "../../frontend/mobile/src/l4-features/create/draft.ts";
import { activityPatch, allowedVisibilities, asksLevelIn, baseOf, sendEdit } from "../../frontend/mobile/src/l4-features/manage/patch.ts";
import { hostWindow } from "../../frontend/mobile/src/l4-features/manage/window.ts";

const base = {
  id: "a1",
  version: 7,
  status: "published",
  title: "Badminton",
  description: "",
  category_id: "cat",
  visibility: "unlisted",
  starts_at: "2027-01-08T14:00:00Z",
  ends_at: "2027-01-08T16:30:00Z",
  venue: { id: "v1", area_id: "area", name: "Court 1", address: "Jalan 1" },
  min_players: 4,
  max_players: 8,
  waitlist_capacity: 5,
  level: "beginner",
  fee_minor_units: 1250,
  payment_note: "cash",
};
const edit = (change) => activityPatch(base, { ...valuesFor(base), ...change }, change.venue_id ?? "v1", true);

test("the form shows the activity in Malaysia time", () => {
  const values = valuesFor(base);
  assert.deepEqual([values.date, values.start, values.end, values.fee], ["2027-01-08", "22:00", "00:30", "12.5"]);
  assert.equal(valuesFor({ ...base, fee_minor_units: 0 }).fee, "");
});

test("nothing changed means no request", () => {
  assert.equal(edit({}), null);
  assert.equal(edit({ title: "Badminton " }), null);
});

test("only the changed fields are sent, with the version", () => {
  assert.deepEqual(edit({ title: "Doubles" }), { version: 7, title: "Doubles" });
  assert.deepEqual(edit({ paid: false }), { version: 7, fee_minor_units: 0 });
  assert.deepEqual(edit({ venue_id: "v2" }), { version: 7, venue_id: "v2" });
  assert.deepEqual(edit({ waitlist: 0 }), { version: 7, waitlist_capacity: 0 });
});

test("the meeting point, the tags and the payment note can be changed and cleared", () => {
  const full = { ...base, meeting_point: "Main entrance", tags: ["doubles", "indoor"] };
  const change = (values) => activityPatch(full, { ...valuesFor(full), ...values }, "v1", true);
  assert.equal(change({}), null);
  assert.deepEqual(change({ meeting_point: "Lobby " }), { version: 7, meeting_point: "Lobby" });
  assert.deepEqual(change({ meeting_point: " " }), { version: 7, meeting_point: null });
  assert.deepEqual(change({ tags: ["doubles"] }), { version: 7, tags: ["doubles"] });
  assert.deepEqual(change({ tags: [] }), { version: 7, tags: [] });
  assert.deepEqual(change({ payment_note: "Transfer" }), { version: 7, payment_note: "Transfer" });
  assert.deepEqual(change({ payment_note: "" }), { version: 7, payment_note: null });
  // The server drops the note with the price.
  assert.deepEqual(change({ paid: false }), { version: 7, fee_minor_units: 0 });
});

test("teams are sent only when the switch changed, and not where they are no longer possible", () => {
  const teams = { ...base, teams_enabled: true };
  const change = (values, asksLevel = true) => activityPatch(teams, { ...valuesFor(teams), ...values }, "v1", asksLevel);
  assert.deepEqual(edit({ teams_enabled: true }), { version: 7, teams_enabled: true });
  assert.equal(change({}), null);
  assert.deepEqual(change({ teams_enabled: false }), { version: 7, teams_enabled: false });
  // The server turns them off with these changes; the switch is not on the page then.
  assert.deepEqual(change({ max_players: 3, min_players: 2 }), { version: 7, min_players: 2, max_players: 3 });
  assert.deepEqual(change({ category_id: "walk" }, false), { version: 7, category_id: "walk" });
});

const photo = (version) => ({ ...base, version, cover_url: `/media/cover/${version}.webp` });

test("a new photo raises the version and does not stop an edit; another title does", () => {
  assert.equal(baseOf(base, photo(8)).version, 8);
  assert.deepEqual(activityPatch(baseOf(base, photo(8)), { ...valuesFor(base), title: "Doubles" }, "v1", true), { version: 8, title: "Doubles" });
  assert.equal(baseOf(base, { ...photo(8), title: "Singles" }), base);
  assert.equal(baseOf(base, { ...photo(8), venue: { ...base.venue, id: "v2" } }), base);
  // An older answer that comes late.
  assert.equal(baseOf(photo(8), base).version, 8);
});

/** Saves the edit against a server that is at `latest` and refuses every other version. */
async function saveTo(latest, readLatest = async () => latest) {
  const sent = [];
  const send = async ({ version }) => {
    sent.push(version);
    if (version !== latest.version) throw new Error("stale");
  };
  const outcome = await sendEdit(base, send, { isStale: (cause) => cause.message === "stale", readLatest }).then(
    () => "saved",
    (cause) => cause.message,
  );
  return { sent, outcome };
}

test("an edit is sent again for the version of a photo that the page did not know of", async () => {
  assert.deepEqual(await saveTo(base), { sent: [7], outcome: "saved" });
  assert.deepEqual(await saveTo(photo(9)), { sent: [7, 9], outcome: "saved" });
});

test("an edit is not sent again when something in the form has changed, the activity is gone or it cannot be read", async () => {
  assert.deepEqual(await saveTo({ ...photo(9), max_players: 10 }), { sent: [7], outcome: "stale" });
  assert.deepEqual(await saveTo(photo(9), async () => null), { sent: [7], outcome: "stale" });
  assert.deepEqual(await saveTo(photo(9), () => Promise.reject(new Error("offline"))), { sent: [7], outcome: "offline" });
  // The photo has changed once more meanwhile: once is enough, the host can press Save again.
  assert.deepEqual(await saveTo(photo(9), async () => photo(8)), { sent: [7, 8], outcome: "stale" });
});

test("an edit that failed for another reason is not sent again, also when there is a newer version", async () => {
  const sent = [];
  const send = async ({ version }) => {
    sent.push(version);
    throw new Error("offline");
  };
  await assert.rejects(sendEdit(base, send, { isStale: (cause) => cause.message === "stale", readLatest: async () => photo(9) }), /offline/);
  assert.deepEqual(sent, [7]);
});

test("whether a level is asked follows the category in the form, also one that is in no list any more", () => {
  const activity = { category_id: "retired", asks_level: true };
  const list = [{ id: "walk", asks_level: false }, { id: "tennis", asks_level: true }];
  assert.equal(asksLevelIn(activity, "retired", list), true);
  assert.equal(asksLevelIn(activity, "walk", list), false);
  assert.equal(asksLevelIn(activity, "tennis", list), true);
  assert.equal(asksLevelIn(activity, "tennis", undefined), undefined);
});

test("a new start moves the end's day too; a new end leaves the start alone", () => {
  assert.deepEqual(edit({ date: "2027-01-09" }), { version: 7, starts_at: "2027-01-09T14:00:00.000Z", ends_at: "2027-01-09T16:30:00.000Z" });
  assert.deepEqual(edit({ end: "23:00" }), { version: 7, ends_at: "2027-01-08T15:00:00.000Z" });
});

test("a published activity can only become more visible", () => {
  assert.deepEqual(allowedVisibilities(base), ["unlisted", "public"]);
  assert.deepEqual(allowedVisibilities({ ...base, visibility: "public" }), ["public"]);
  assert.equal(allowedVisibilities({ ...base, status: "draft" }).length, 3);
});

test("editing ends at the start, cancelling a day after the end", () => {
  const at = (time, status = "published") => hostWindow({ ...base, status }, Date.parse(time));
  const before = at("2027-01-08T13:59:59Z");
  assert.deepEqual([before.canEdit, before.canCancel, before.beforeStart, before.started], [true, true, true, false]);
  const started = at("2027-01-08T14:00:00Z");
  assert.deepEqual([started.canEdit, started.canCancel, started.started], [false, true, true]);
  assert.equal(at("2027-01-09T16:30:00Z").canCancel, false);
  assert.equal(at("2027-01-08T13:00:00Z", "cancelled").canCancel, false);
});

test("the Teams tab is there while teams are on, also after the end, and not when cancelled", () => {
  const has = (status, teams_enabled = true) => hostWindow({ ...base, status, teams_enabled }, 0).hasTeams;
  assert.deepEqual(["published", "completed", "draft", "cancelled"].map((status) => has(status)), [true, true, false, false]);
  assert.equal(has("published", false), false);
  // An answer from before teams existed.
  assert.equal(hostWindow(base, 0).hasTeams, false);
});

test("the shortfall warning is only asked for in the 24 hours before the start, while published", () => {
  const asks = (time, status = "published") => hostWindow({ ...base, status }, Date.parse(time)).mayFallShort;
  assert.equal(asks("2027-01-07T13:59:59Z"), false);
  assert.equal(asks("2027-01-07T14:00:00Z"), true);
  assert.equal(asks("2027-01-08T13:59:59Z"), true);
  assert.equal(asks("2027-01-08T14:00:00Z"), false);
  assert.equal(asks("2027-01-08T10:00:00Z", "draft"), false);
  assert.equal(asks("2027-01-08T10:00:00Z", "cancelled"), false);
});
