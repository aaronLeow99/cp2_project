// The photo of a new activity (ADR 0031, 5): draft, photo, publish. What is published always has the photo that the
// host chose last, and a photo that fails never publishes or doubles the activity.
import assert from "node:assert/strict";
import { test } from "node:test";

import { EMPTY_VALUES, parseDraft, serializeDraft } from "../../frontend/mobile/src/l4-features/create/draft.ts";
import { CreateFailure, DraftChanged, PhotoFailure } from "../../frontend/mobile/src/l4-features/create/failure.ts";
import { afterReading, dropPhoto, SETTLES } from "../../frontend/mobile/src/l4-features/create/photo-step.ts";
import { createAndPublish } from "../../frontend/mobile/src/l4-features/create/publish.ts";
import { viewOf } from "./server-draft.mjs";

const values = { ...EMPTY_VALUES, title: "Badminton", category_id: "cat", date: "2027-01-08", start: "20:00", end: "22:00", venue_id: "v1" };
const RED = { uri: "file:///cache/red.jpeg" };
const BLUE = { uri: "file:///cache/blue.jpeg" };

const stale = () => new CreateFailure("activity:photo.failed", "STALE_ACTIVITY_VERSION");

/**
 * A server with one activity, which refuses an old version as the real one does. `next` says how the next request of a
 * kind goes: "lost before" never arrives, "lost after" is done but the answer is lost, a CreateFailure is a refusal,
 * and a function is what happens on the server while the request itself never arrives.
 */
function server() {
  const activity = { id: "a1", version: 0, status: "none", cover_url: null };
  const next = {};
  const log = [];
  /** What happens on the server while the page waits. */
  const later = [];
  const pauses = [];
  let uploads = 0;
  const go = (name, work) => async (...input) => {
    log.push(name);
    const how = next[name]?.shift();
    if (how instanceof Error) throw how;
    if (typeof how === "function") how();
    if (how === "lost before" || typeof how === "function") throw new CreateFailure("activity:create.failed", undefined, true);
    const answer = work(...input);
    if (how === "lost after") throw new CreateFailure("activity:create.failed", undefined, true);
    return answer;
  };
  const send = {
    newKey: () => "key",
    pause: async (ms) => {
      pauses.push(ms);
      later.shift()?.();
    },
    createVenue: go("venue", () => ({ id: "v1", address_conflict: false })),
    createDraft: go("create", (body) => {
      assert.equal(activity.status, "none", "a second activity");
      return { ...Object.assign(activity, viewOf(body, { area_id: "", name: "", address: "" }), { status: "draft", version: 1 }) };
    }),
    uploadPhoto: go("upload", (_id, photo, version) => {
      if (version !== activity.version) throw stale();
      activity.version++;
      // Every upload has an address of its own, also of the same photo.
      activity.cover_url = `${photo.uri}#${++uploads}`;
      return { cover_url: activity.cover_url, version: activity.version };
    }),
    removePhoto: go("remove", () => {
      if (activity.cover_url) activity.version++;
      activity.cover_url = null;
    }),
    readActivity: go("read", () => ({ ...activity })),
    publishDraft: go("publish", (_id, version) => {
      if (version !== activity.version || activity.status !== "draft") throw stale();
      activity.status = "published";
      activity.version++;
      return { ...activity };
    }),
  };
  return { activity, next, log, later, pauses, send };
}

/** The page: what it keeps between two presses of Publish, by way of the file on the phone. */
function page(remote, photo) {
  const state = { draft: { values, ...(photo ? { photo: "chosen" } : {}) }, part: photo ?? null };
  const save = (draft) => {
    state.draft = parseDraft(serializeDraft("me", draft), "me");
    if (draft.photo !== "chosen") state.part = null;
  };
  return {
    state,
    choose: (part) => Object.assign(state, { part, draft: { ...state.draft, photo: "chosen" } }),
    remove: () => Object.assign(state, { part: null, draft: { ...state.draft, photo: "removed" } }),
    /** The text stays on the phone, the photo does not. */
    reopen: () => Object.assign(state, { part: null }),
    press: () => {
      remote.log.length = 0;
      return createAndPublish(state.draft, save, remote.send, state.part);
    },
  };
}
const shows = (remote, photo) => remote.activity.cover_url?.split("#")[0] === photo.uri;
const refused = (key) => new CreateFailure(key);

test("the photo goes to the draft before that is published, and its version is the one to publish", async () => {
  const remote = server();
  const create = page(remote, RED);
  const { kind, activity } = await create.press();
  assert.deepEqual(remote.log, ["create", "upload", "publish"]);
  assert.deepEqual([kind, activity.status, activity.version], ["published", "published", 3]);
  assert.ok(shows(remote, RED));
  assert.equal(create.state.part, null);
});

test("without a photo nothing about one is sent", async () => {
  const remote = server();
  await page(remote).press();
  assert.deepEqual(remote.log, ["create", "publish"]);
});

test("a photo that fails leaves a draft; the next press sends it to the same activity", async () => {
  const remote = server();
  remote.next.upload = ["lost before"];
  const create = page(remote, RED);
  await assert.rejects(create.press(), PhotoFailure);
  assert.equal(remote.activity.status, "draft");
  assert.equal(create.state.part, RED);
  await create.press();
  assert.deepEqual(remote.log, ["read", "upload", "publish"]);
  assert.ok(shows(remote, RED));
});

test("the old photo is there, publishing failed, a new one is chosen and its upload is cut off: the new one is published", async () => {
  const remote = server();
  remote.next.publish = ["lost before"];
  const create = page(remote, RED);
  await assert.rejects(create.press());
  assert.ok(shows(remote, RED));
  assert.equal(remote.activity.status, "draft");

  create.choose(BLUE);
  remote.next.upload = ["lost before"];
  await assert.rejects(create.press(), PhotoFailure);
  // The server has a photo, but it is the old one.
  assert.ok(shows(remote, RED));
  assert.deepEqual([remote.activity.status, create.state.part], ["draft", BLUE]);

  await create.press();
  assert.equal(remote.activity.status, "published");
  assert.ok(shows(remote, BLUE));
});

test("a photo that arrived although its answer was lost is not sent again, also in the place of an old one", async () => {
  const remote = server();
  remote.next.upload = ["lost after"];
  await page(remote, RED).press();
  assert.deepEqual(remote.log, ["create", "upload", "read", "publish"]);
  assert.ok(shows(remote, RED));

  const second = server();
  second.next.publish = ["lost before"];
  const create = page(second, RED);
  await assert.rejects(create.press());
  create.choose(BLUE);
  // Nor can the draft be read right after it: the next press finds out.
  second.next.upload = ["lost after"];
  second.next.read = ["answered", "lost before"];
  await assert.rejects(create.press(), PhotoFailure);
  await create.press();
  assert.deepEqual(second.log, ["read", "publish"]);
  assert.ok(shows(second, BLUE));
});

test("after two different photos without an answer, a new address does not say whose it is, so the last one is sent", async () => {
  const remote = server();
  const create = page(remote, RED);
  remote.next.upload = ["lost after"];
  remote.next.read = ["lost before"];
  await assert.rejects(create.press());
  create.choose(BLUE);
  remote.next.upload = ["lost before"];
  await assert.rejects(create.press());
  assert.ok(shows(remote, RED));
  await create.press();
  assert.ok(shows(remote, BLUE));
  assert.equal(remote.activity.status, "published");
});

test("an earlier photo that arrives late is not taken for the one that was sent last", async () => {
  const remote = server();
  const create = page(remote, RED);
  remote.next.upload = ["lost before"];
  await assert.rejects(create.press());
  create.choose(BLUE);
  // The server was still busy with the red one.
  remote.next.upload = [() => Object.assign(remote.activity, { version: 2, cover_url: `${RED.uri}#late` })];
  await assert.rejects(create.press(), PhotoFailure);
  assert.deepEqual([create.state.part, create.state.draft.server.unsure], [BLUE, [RED.uri, BLUE.uri]]);
  // Nor after the app was closed: the host sees it on the page, and is asked to choose again.
  const before = { ...create.state.draft, server: { ...create.state.draft.server, cover: undefined } };
  assert.equal(afterReading(before, await remote.send.readActivity()).photo, "chosen");
  await create.press();
  assert.ok(shows(remote, BLUE));
  assert.equal(remote.activity.status, "published");
});

test("every retry publishes the newest version", async () => {
  const remote = server();
  const create = page(remote, RED);
  // The photo arrives; the publish, and the reading after it, do not.
  remote.next.publish = ["lost before"];
  remote.next.read = ["lost before"];
  await assert.rejects(create.press());
  assert.deepEqual([create.state.draft.server.version, remote.activity.version], [2, 2]);
  remote.activity.version = 7;
  await create.press();
  assert.equal(remote.activity.status, "published");
  assert.ok(shows(remote, RED));
});

test("too many uploads in an hour: the reason is told, and it can be published without the photo", async () => {
  const remote = server();
  const create = page(remote, RED);
  remote.next.upload = [refused("activity:photo.tooOften")];
  await assert.rejects(create.press(), (cause) => cause instanceof PhotoFailure && cause.key === "activity:photo.tooOften");
  assert.equal(create.state.part, RED);
  assert.equal(create.state.draft.server.unsure, undefined);
  create.remove();
  await create.press();
  assert.deepEqual(remote.log, ["read", "publish"]);
  assert.deepEqual([remote.activity.status, remote.activity.cover_url], ["published", null]);
});

test("without the photo also takes off one that the server has, or may have", async () => {
  for (const [how, first] of [["lost before", "publish"], ["lost after", "upload"]]) {
    const remote = server();
    const create = page(remote, RED);
    remote.next[first] = [how];
    remote.next.read = ["lost before"];
    await assert.rejects(create.press());
    assert.ok(shows(remote, RED));
    create.remove();
    await create.press();
    assert.deepEqual(remote.log, ["read", "remove", "read", "publish"], first);
    assert.deepEqual([remote.activity.status, remote.activity.cover_url], ["published", null]);
  }
});

test("a photo that the server saves late does not appear on an activity that was published without it", async () => {
  const remote = server();
  const create = page(remote, RED);
  remote.next.upload = ["lost before"];
  await assert.rejects(create.press());
  create.remove();
  remote.later.push(() => Object.assign(remote.activity, { version: 2, cover_url: `${RED.uri}#late` }));
  await create.press();
  assert.deepEqual([remote.activity.status, remote.activity.cover_url], ["published", null]);
  assert.equal(remote.pauses.length, 1);
  assert.ok(remote.pauses[0] > SETTLES - 5000 && remote.pauses[0] <= SETTLES);
});

test("nor does it take the place of a photo that was chosen after it", async () => {
  const remote = server();
  const create = page(remote, RED);
  remote.next.upload = ["lost before"];
  await assert.rejects(create.press());
  create.choose(BLUE);
  remote.later.push(() => Object.assign(remote.activity, { version: 2, cover_url: `${RED.uri}#late` }));
  await create.press();
  assert.deepEqual([remote.activity.status, remote.later.length], ["published", 0]);
  assert.ok(shows(remote, BLUE));
});

test("it waits only while the earlier photo can still be saved, and never for the same photo or without one", async () => {
  const lost = async (change) => {
    const remote = server();
    const create = page(remote, RED);
    remote.next.upload = ["lost before"];
    await assert.rejects(create.press());
    change(create);
    await create.press();
    return remote.pauses;
  };
  assert.deepEqual(await lost(() => undefined), []);
  assert.deepEqual(await lost((create) => { create.remove(); create.state.draft.server.until = Date.now() - 1; }), []);
  // The app was closed during the upload: its request ended then, so the time for that is not waited for.
  assert.deepEqual(await lost((create) => { create.remove(); create.state.draft.server.until = Date.now() + 80_000; }), [SETTLES]);
  const plain = server();
  await page(plain).press();
  assert.deepEqual(plain.pauses, []);
});

/** A draft with the red photo, whose publish failed. */
async function failedOnce() {
  const remote = server();
  const create = page(remote, RED);
  remote.next.publish = ["lost before"];
  await assert.rejects(create.press());
  return { remote, create };
}
const appears = (remote) => () => Object.assign(remote.activity, { version: remote.activity.version + 1, cover_url: `${RED.uri}#late` });

test("a photo that comes back after it was taken off is taken off again, up to three times", async () => {
  const { remote, create } = await failedOnce();
  create.remove();
  const remove = remote.send.removePhoto;
  let back = 2;
  remote.send.removePhoto = async (id) => {
    await remove(id);
    if (back-- > 0) appears(remote)();
  };
  await create.press();
  assert.deepEqual(remote.log, ["read", "remove", "read", "remove", "read", "remove", "read", "publish"]);
  assert.deepEqual([remote.activity.status, remote.activity.cover_url], ["published", null]);

  const second = await failedOnce();
  second.create.remove();
  const again = second.remote.send.removePhoto;
  second.remote.send.removePhoto = async (id) => {
    await again(id);
    appears(second.remote)();
  };
  await assert.rejects(second.create.press(), (cause) => cause instanceof PhotoFailure && cause.key === "activity:photo.removeFailed");
  assert.equal(second.remote.log.filter((name) => name === "remove").length, 3);
  assert.equal(second.remote.activity.status, "draft");
  assert.equal(second.create.state.draft.photo, "removed");
});

test("a photo that appears just before a publish without one is taken off too", async () => {
  const { remote, create } = await failedOnce();
  create.remove();
  const publish = remote.send.publishDraft;
  let late = true;
  remote.send.publishDraft = (...input) => {
    if (late) appears(remote)();
    late = false;
    return publish(...input);
  };
  await create.press();
  assert.deepEqual(remote.log, ["read", "remove", "read", "publish", "read", "remove", "read", "publish"]);
  assert.deepEqual([remote.activity.status, remote.activity.cover_url], ["published", null]);
});

test("an activity that turns out to be published after the photo was taken off is done", async () => {
  const { remote, create } = await failedOnce();
  create.remove();
  const remove = remote.send.removePhoto;
  remote.send.removePhoto = async (id) => {
    await remove(id);
    Object.assign(remote.activity, { status: "published", version: 9 });
  };
  const { kind, activity } = await create.press();
  assert.deepEqual([kind, activity.version, remote.log.includes("publish")], ["published", 9, false]);
});

test("a photo is sent for the version that was read, and once more when only that has changed", async () => {
  const { remote, create } = await failedOnce();
  create.choose(BLUE);
  const upload = remote.send.uploadPhoto;
  const versions = [];
  remote.send.uploadPhoto = (id, photo, version) => {
    versions.push(version);
    if (versions.length === 1) remote.activity.version++;
    return upload(id, photo, version);
  };
  await create.press();
  assert.deepEqual(versions, [2, 3]);
  assert.deepEqual(remote.log, ["read", "upload", "read", "upload", "publish"]);
  assert.ok(shows(remote, BLUE));
});

test("a photo that is refused for the version stops at an edited draft, and at a published one", async () => {
  const edited = await failedOnce();
  edited.create.choose(BLUE);
  edited.remote.next.upload = [stale()];
  const upload = edited.remote.send.uploadPhoto;
  edited.remote.send.uploadPhoto = (...input) => {
    Object.assign(edited.remote.activity, { title: "Tennis", version: 8 });
    return upload(...input);
  };
  await assert.rejects(edited.create.press(), DraftChanged);
  assert.deepEqual([edited.create.state.draft.values.title, edited.create.state.draft.photo, edited.create.state.part], ["Tennis", "chosen", BLUE]);
  edited.remote.send.uploadPhoto = upload;
  await edited.create.press();
  assert.equal(edited.remote.activity.status, "published");
  assert.ok(shows(edited.remote, BLUE));

  const done = await failedOnce();
  done.create.choose(BLUE);
  const first = done.remote.send.uploadPhoto;
  done.remote.send.uploadPhoto = (...input) => {
    Object.assign(done.remote.activity, { status: "published", version: 5 });
    return first(...input);
  };
  assert.equal((await done.create.press()).kind, "published");
  assert.ok(shows(done.remote, RED));
});

test("a photo that is refused for the version again and again fails as a photo", async () => {
  const { remote, create } = await failedOnce();
  create.choose(BLUE);
  remote.next.upload = [stale(), stale(), stale(), stale()];
  await assert.rejects(create.press(), PhotoFailure);
  assert.equal(remote.log.filter((name) => name === "upload").length, 3);
  assert.deepEqual([remote.activity.status, create.state.part, create.state.draft.server.unsure], ["draft", BLUE, undefined]);
});

test("an edit that is found after a photo without an answer is shown, and the photo is still known as unsure", async () => {
  const { remote, create } = await failedOnce();
  create.choose(BLUE);
  remote.next.upload = [() => Object.assign(remote.activity, { title: "Tennis", version: 8 })];
  await assert.rejects(create.press(), DraftChanged);
  assert.deepEqual([create.state.draft.values.title, create.state.draft.photo, create.state.draft.server.unsure], ["Tennis", "chosen", [BLUE.uri]]);
});

test("a photo that could not be taken off is not published; the next press tries it again", async () => {
  const remote = server();
  const create = page(remote, RED);
  remote.next.publish = ["lost before"];
  await assert.rejects(create.press());
  create.remove();
  remote.next.remove = ["lost before"];
  await assert.rejects(create.press(), PhotoFailure);
  assert.equal(remote.activity.status, "draft");
  await create.press();
  assert.deepEqual([remote.activity.status, remote.activity.cover_url], ["published", null]);
});

test("a refused photo does not make an earlier one without an answer certain", async () => {
  const remote = server();
  const create = page(remote, RED);
  remote.next.upload = ["lost before", refused("activity:photo.tooOften")];
  await assert.rejects(create.press());
  await assert.rejects(create.press());
  assert.deepEqual(create.state.draft.server.unsure, [RED.uri]);
});

test("after the app was closed the photo that arrived is found, and one that did not must be chosen again", async () => {
  const remote = server();
  const create = page(remote, RED);
  remote.next.upload = ["lost after"];
  remote.next.read = ["lost before"];
  await assert.rejects(create.press());
  create.reopen();
  const found = afterReading(create.state.draft, await remote.send.readActivity());
  assert.deepEqual([found.photo, found.server], [undefined, { id: "a1", version: 2, cover: remote.activity.cover_url }]);

  const other = server();
  const second = page(other, RED);
  other.next.upload = ["lost before"];
  await assert.rejects(second.press());
  second.reopen();
  assert.equal(afterReading(second.state.draft, await other.send.readActivity()).photo, "chosen");
  // Publishing goes on without it.
  await second.press();
  assert.deepEqual([other.activity.status, other.activity.cover_url], ["published", null]);
});

test("the saved draft keeps what is known of the photo, and nothing that does not fit", () => {
  const kept = { id: "a1", version: 2, cover: "/media/cover/1.webp", unsure: [RED.uri], until: 5 };
  const again = (rest) => parseDraft(JSON.stringify({ user: "me", values, ...rest }), "me");
  assert.deepEqual(again({ server: kept, photo: "chosen" }), { values, server: kept, photo: "chosen" });
  assert.equal(again({ photo: "removed" }).photo, "removed");
  assert.deepEqual(again({ server: { id: "a1", version: 2, cover: 5, unsure: [7], until: "5" }, photo: "x" }), { values, server: { id: "a1", version: 2 } });
});

test("a draft that is given up loses its photo, but an activity that turns out to be published keeps it", async () => {
  const known = { id: "a1", version: 2, cover: "x" };
  for (const [status, left] of [["draft", null], ["published", "x"]]) {
    const remote = server();
    Object.assign(remote.activity, { status, version: 2, cover_url: "x" });
    await dropPhoto(known, remote.send);
    assert.equal(remote.activity.cover_url, left);
  }
  const remote = server();
  await dropPhoto({ id: "a1", version: 1 }, remote.send);
  assert.deepEqual([remote.log, remote.pauses], [[], []]);
});

test("a draft that is given up also loses a photo that the server saves late", async () => {
  const remote = server();
  const create = page(remote, RED);
  remote.next.upload = ["lost before"];
  await assert.rejects(create.press());
  remote.later.push(() => Object.assign(remote.activity, { version: 2, cover_url: `${RED.uri}#late` }));
  await dropPhoto(create.state.draft.server, remote.send);
  assert.deepEqual([remote.later.length, remote.activity.status, remote.activity.cover_url], [0, "draft", null]);
});
