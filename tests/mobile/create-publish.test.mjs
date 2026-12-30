// One press of Publish never makes two activities, whatever the network does (A1.04).
import assert from "node:assert/strict";
import { test } from "node:test";

import { EMPTY_VALUES } from "../../frontend/mobile/src/l4-features/create/draft.ts";
import { CreateFailure, DraftChanged } from "../../frontend/mobile/src/l4-features/create/failure.ts";
import { activityBody, afterRead, createAndPublish, placeLine, withPossibleTeams } from "../../frontend/mobile/src/l4-features/create/publish.ts";
import { viewOf } from "./server-draft.mjs";

const values = {
  ...EMPTY_VALUES,
  title: " Badminton doubles ",
  category_id: "cat",
  date: "2027-01-08",
  start: "22:00",
  end: "00:30",
  area_id: "area",
  venue: "Court 1",
  address: "Jalan 1",
  payment_note: "cash",
};
const lost = () => new CreateFailure("activity:create.failed", undefined, true);
const refused = (code) => new CreateFailure("activity:create.failed", code);
const COURT = { area_id: "area", name: "Court 1", address: "Jalan 1" };
const activity = (status, version = 1, changes = {}) => ({ ...viewOf(activityBody(values, "v1"), COURT), id: "a1", version, status, ...changes });

/** Requests that answer from lists; `log` records each call and `saved` each saved draft. */
function setup(answers = {}) {
  const log = [];
  const saved = [];
  const defaults = {
    createVenue: [{ id: "v1", address_conflict: false }],
    createDraft: [activity("draft")],
    publishDraft: [activity("published", 2)],
    readActivity: [activity("draft", 5)],
  };
  const lists = { ...defaults, ...answers };
  const reply = (name) => async (...input) => {
    log.push([name, ...input]);
    const answer = lists[name].shift();
    if (answer instanceof Error) throw answer;
    return answer;
  };
  let keys = 0;
  const send = Object.fromEntries(Object.keys(defaults).map((name) => [name, reply(name)]));
  send.newKey = () => `key-${++keys}`;
  return { log, saved, names: () => log.map(([name]) => name), run: (draft) => createAndPublish(draft, (next) => saved.push(next), send) };
}

test("a new activity makes the venue, the draft, then publishes with the host's seat", async () => {
  const flow = setup();
  const outcome = await flow.run({ values });
  assert.deepEqual([outcome.kind, outcome.activity.status], ["published", "published"]);
  assert.deepEqual(flow.names(), ["createVenue", "createDraft", "publishDraft"]);
  assert.deepEqual(flow.log[2], ["publishDraft", "a1", 1, true]);
});

test("the body has Malaysia times over midnight, a trimmed title and no note for a free activity", () => {
  const body = activityBody(values, "v1");
  assert.equal(body.starts_at, "2027-01-08T14:00:00.000Z");
  assert.equal(body.ends_at, "2027-01-08T16:30:00.000Z");
  assert.equal(body.title, "Badminton doubles");
  assert.equal(body.payment_note, null);
  assert.equal(body.fee_minor_units, 0);
  assert.equal("gear_items" in body, false);
  const paid = activityBody({ ...values, paid: true, fee: "12.50" }, "v1");
  assert.deepEqual([paid.fee_minor_units, paid.payment_note], [1250, "cash"]);
});

test("a name that is saved with another address asks first: nothing is created or saved", async () => {
  const venue = { id: "v9", area_id: "area", name: "Court 1", address: "Jalan 9", address_conflict: true };
  const flow = setup({ createVenue: [venue] });
  assert.deepEqual(await flow.run({ values }), { kind: "address_conflict", venue });
  assert.deepEqual(flow.names(), ["createVenue"]);
  assert.deepEqual(flow.saved, []);
});

test("the meeting point and the tags are sent only when there are any", () => {
  const plain = activityBody({ ...values, meeting_point: "  " }, "v1");
  assert.deepEqual(["meeting_point" in plain, "tags" in plain], [false, false]);
  const full = activityBody({ ...values, meeting_point: " Main entrance ", tags: ["doubles"] }, "v1");
  assert.deepEqual([full.meeting_point, full.tags], ["Main entrance", ["doubles"]]);
});

test("teams are sent only when they are on, and only where they are possible", () => {
  assert.equal("teams_enabled" in activityBody(values, "v1"), false);
  const on = { ...values, teams_enabled: true, max_players: 4 };
  assert.equal(activityBody(on, "v1").teams_enabled, true);
  // The host turned teams on, then took a category without a level or fewer spots: the switch is gone.
  assert.equal(withPossibleTeams(on, true).teams_enabled, true);
  assert.equal(withPossibleTeams(on, false).teams_enabled, false);
  assert.equal(withPossibleTeams(on, undefined).teams_enabled, false);
  assert.equal(withPossibleTeams({ ...on, max_players: 3 }, true).teams_enabled, false);
  assert.equal(withPossibleTeams({ ...on, max_players: NaN }, true).teams_enabled, false);
});

test("the request is saved before it is sent, and an unanswered one is sent again unchanged", async () => {
  const first = setup({ createDraft: [lost()] });
  await assert.rejects(first.run({ values }));
  const kept = first.saved.at(-1);
  assert.equal(kept.request.key, "key-1");

  const second = setup();
  await second.run(kept);
  assert.deepEqual(second.names(), ["createDraft", "publishDraft"]);
  assert.deepEqual(second.log[0], ["createDraft", kept.request.body, "key-1"]);
});

test("a refused create unlocks the form, so the host can change it", async () => {
  const flow = setup({ createDraft: [refused("ACTIVITY_NOT_FOUND")] });
  await assert.rejects(flow.run({ values }));
  assert.deepEqual(flow.saved.at(-1), { values });
});

test("a draft the server already has is read and published in its newest version, not made again", async () => {
  const flow = setup();
  await flow.run({ values, server: { id: "a1", version: 3 } });
  assert.deepEqual(flow.log, [["readActivity", "a1"], ["publishDraft", "a1", 5, true]]);
});

test("an unanswered publish is settled by reading the activity", async () => {
  const done = setup({ publishDraft: [lost()], readActivity: [activity("published", 4)] });
  assert.equal((await done.run({ values })).activity.version, 4);

  const open = setup({ publishDraft: [lost()] });
  await assert.rejects(open.run({ values }));
  assert.deepEqual(open.saved.at(-1).server, { id: "a1", version: 5 });
});

test("a clash with another booking or an unverified email is said at once", async () => {
  for (const code of ["RSVP_TIME_CONFLICT", "EMAIL_NOT_VERIFIED"]) {
    const flow = setup({ publishDraft: [refused(code)] });
    await assert.rejects(flow.run({ values }), (cause) => cause.code === code);
    assert.equal(flow.names().includes("readActivity"), false);
  }
});

const kept = { values, server: { id: "a1", version: 1 } };

test("a draft that was edited in another place is not published before the host has seen the new details", async () => {
  const edited = activity("draft", 4, { title: "Tennis", max_players: 12, fee_minor_units: 1250, payment_note: "bank", venue: { id: "v2", area_id: "b", name: "Hall", address: "Jalan 2" } });
  const flow = setup({ readActivity: [edited, edited] });
  const mine = { ...values, host_plays: false, gear_items: [{ name: "Net", quantity: 1 }] };
  await assert.rejects(flow.run({ ...kept, values: mine }), (cause) => cause instanceof DraftChanged && cause.key === "errors:rsvp.stale" && cause.values.title === "Tennis");
  assert.deepEqual(flow.names(), ["readActivity"]);
  const next = flow.saved.at(-1);
  const { title, max_players, paid, fee, payment_note, venue, address, area_id, venue_id } = next.values;
  assert.deepEqual([title, max_players, paid, fee, payment_note, venue, address, area_id, venue_id], ["Tennis", 12, true, "12.5", "bank", "Hall", "Jalan 2", "b", "v2"]);
  // Only this phone knows these.
  assert.deepEqual([next.values.host_plays, next.values.gear_items], [false, mine.gear_items]);
  assert.equal(next.server.version, 4);
  // The second press publishes what the host has now seen.
  await flow.run(next);
  assert.deepEqual(flow.log.at(-1), ["publishDraft", "a1", 4, false]);
});

test("each detail that the review shows counts as a change", () => {
  const same = activity("draft", 2);
  assert.equal(afterRead(kept, same).changed, false);
  const other = {
    title: "Tennis",
    category_id: "x",
    description: "New",
    starts_at: "2027-01-08T13:00:00Z",
    ends_at: "2027-01-08T17:00:00Z",
    min_players: 4,
    max_players: 20,
    waitlist_capacity: 3,
    fee_minor_units: 500,
    level: "beginner",
    visibility: "unlisted",
    meeting_point: "Gate",
    tags: ["doubles"],
    teams_enabled: true,
    venue: { ...same.venue, address: "Jalan 9" },
  };
  for (const [field, value] of Object.entries(other)) assert.equal(afterRead(kept, { ...same, [field]: value }).changed, true, field);
});

test("an edit between the reading and the publish is found by the server's refusal", async () => {
  const flow = setup({ publishDraft: [refused("STALE_ACTIVITY_VERSION")], readActivity: [activity("draft"), activity("draft", 2, { title: "Tennis" })] });
  await assert.rejects(flow.run(kept), DraftChanged);
  assert.deepEqual(flow.names(), ["readActivity", "publishDraft", "readActivity"]);
  assert.equal(flow.saved.at(-1).values.title, "Tennis");
});

test("only another version or photo does not stop the publish, and the tries have an end", async () => {
  const stale = () => refused("STALE_ACTIVITY_VERSION");
  const flow = setup({ publishDraft: [stale(), activity("published", 7)], readActivity: [activity("draft", 5), activity("draft", 6, { cover_url: "/new.webp" })] });
  assert.equal((await flow.run(kept)).kind, "published");
  assert.deepEqual(flow.log.at(-1), ["publishDraft", "a1", 6, true]);

  const never = setup({ publishDraft: Array.from({ length: 9 }, stale), readActivity: Array.from({ length: 9 }, (_, i) => activity("draft", i + 2)) });
  await assert.rejects(never.run(kept), (cause) => cause.code === "STALE_ACTIVITY_VERSION");
  assert.equal(never.names().filter((name) => name === "publishDraft").length, 3);
});

test("a draft that is published already is not published again", async () => {
  const flow = setup({ readActivity: [activity("published", 6, { title: "Tennis" })] });
  assert.equal((await flow.run(kept)).activity.version, 6);
  assert.deepEqual(flow.names(), ["readActivity"]);
});

test("what the server tidies is not taken for an edit", async () => {
  const typed = {
    ...values,
    title: "  Badminton doubles ",
    description: " Bring water \n",
    venue: " court 1 ",
    address: " Jalan 1 ",
    meeting_point: "  Main entrance ",
    // A free activity keeps no note, and the tags come back in the catalogue's order.
    payment_note: "cash",
    tags: ["social", "doubles"],
    teams_enabled: true,
  };
  const saved = { ...viewOf(activityBody(typed, "v1"), COURT), id: "a1", version: 1, status: "draft", tags: ["doubles", "social"] };
  assert.equal(afterRead({ values: typed, server: kept.server }, saved).changed, false);
  const paid = { ...typed, paid: true, fee: "12.50" };
  assert.equal(afterRead({ values: paid, server: kept.server }, { ...viewOf(activityBody(paid, "v1"), COURT), id: "a1", version: 1 }).changed, false);

  // The first press does not even ask, whatever the answer looks like.
  const flow = setup({ createDraft: [activity("draft", 1, { title: "BADMINTON" })] });
  assert.equal((await flow.run({ values })).kind, "published");
  assert.equal(flow.names().includes("readActivity"), false);
});

test("a create that is sent again and answered with an edited draft shows the edit first", async () => {
  const request = { key: "key-1", body: activityBody(values, "v1") };
  const flow = setup({ createDraft: [activity("draft", 3, { title: "Tennis" })] });
  await assert.rejects(flow.run({ values, request }), DraftChanged);
  assert.deepEqual([flow.names(), flow.saved.at(-1).values.title, flow.saved.at(-1).server.version], [["createDraft"], "Tennis", 3]);
});

test("the area is not said twice", () => {
  assert.equal(placeLine("Court 1", "Jalan 1, Subang Jaya", "subang jaya"), "Court 1, Jalan 1, Subang Jaya");
  assert.equal(placeLine("Court 1", "Jalan 1", "Subang Jaya"), "Court 1, Jalan 1, Subang Jaya");
});
