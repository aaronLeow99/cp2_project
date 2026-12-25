// One press of Publish never makes two activities, whatever the network does (A1.04).
import assert from "node:assert/strict";
import { test } from "node:test";

import { EMPTY_VALUES } from "../../frontend/mobile/src/l4-features/create/draft.ts";
import { CreateFailure } from "../../frontend/mobile/src/l4-features/create/failure.ts";
import { activityBody, createAndPublish, placeLine } from "../../frontend/mobile/src/l4-features/create/publish.ts";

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
const activity = (status, version = 1) => ({ id: "a1", version, status });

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

test("a draft the server already has is published, not made again", async () => {
  const flow = setup();
  await flow.run({ values, server: { id: "a1", version: 3 } });
  assert.deepEqual(flow.log, [["publishDraft", "a1", 3, true]]);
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

test("the area is not said twice", () => {
  assert.equal(placeLine("Court 1", "Jalan 1, Subang Jaya", "subang jaya"), "Court 1, Jalan 1, Subang Jaya");
  assert.equal(placeLine("Court 1", "Jalan 1", "Subang Jaya"), "Court 1, Jalan 1, Subang Jaya");
});
