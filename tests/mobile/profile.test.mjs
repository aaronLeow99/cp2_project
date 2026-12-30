// The profile (A1.07): the numbers behind the charts, and the rules of the pictures.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";

import { editSchema, profilePatch } from "../../frontend/mobile/src/l4-features/profile/edit.ts";
import { dataUri, imageProblem, isMediaPath, uploadError, noPicture, retryPicture, unsaved } from "../../frontend/mobile/src/l4-features/profile/images.ts";
import { attendanceDays, heatSlot, radarPoint, radarScale } from "../../frontend/mobile/src/l4-features/profile/stats.ts";

test("the heatmap is 20 weeks up to today in Malaysia; days without a record are 0", () => {
  // 17:00 UTC is already the next day in Malaysia.
  const days = attendanceDays([{ date: "2027-01-09", count: 2 }, { date: "2020-01-01", count: 9 }], new Date("2027-01-08T17:00:00Z"));
  assert.equal(days.length, 140);
  assert.deepEqual(days.at(-1), { day: "2027-01-09", count: 2 });
  assert.equal(days.reduce((sum, { count }) => sum + count, 0), 2);
});

test("days stand in columns of a week, Monday first", () => {
  assert.deepEqual(heatSlot("2027-01-04", 0), { column: 0, row: 0 });
  assert.deepEqual(heatSlot("2027-01-04", 7), { column: 1, row: 0 });
  assert.deepEqual(heatSlot("2027-01-10", 0), { column: 0, row: 6 });
  assert.deepEqual(heatSlot("2027-01-10", 1), { column: 1, row: 0 });
});

test("the radar starts at the top, and one visit stays small", () => {
  const top = radarPoint(0, 4, 1);
  assert.ok(Math.abs(top.x) < 1e-9 && top.y === -1);
  assert.equal(radarScale([1, 0]), 5);
  assert.equal(radarScale([12, 0]), 12);
});

const file = (head, size = 64) => {
  const bytes = new Uint8Array(size);
  bytes.set(head);
  return bytes;
};
const JPEG = [0xff, 0xd8, 0xff];

test("a picture is checked by its content and size before it is sent", () => {
  assert.equal(imageProblem("avatar", file(JPEG)), null);
  assert.equal(imageProblem("avatar", file([137, 80, 78, 71, 13, 10, 26, 10])), null);
  assert.equal(imageProblem("avatar", file([..."RIFF0000WEBP"].map((c) => c.charCodeAt(0)))), null);
  assert.equal(imageProblem("avatar", file([..."GIF89a"].map((c) => c.charCodeAt(0)))), "settings:images.unsupported");
  assert.equal(imageProblem("avatar", file(JPEG, 1024 ** 2 + 1)), "settings:images.tooLarge");
  assert.equal(imageProblem("banner", file(JPEG, 1024 ** 2 + 1)), null);
  assert.equal(imageProblem("banner", file(JPEG, 2 * 1024 ** 2 + 1)), "settings:images.tooLarge");
});

test("a refused upload says why", () => {
  assert.deepEqual([413, 415, 503].map(uploadError), ["settings:images.tooLarge", "settings:images.unsupported", "settings:images.saveFailed"]);
});

test("the user's token goes only to the API's own picture path", () => {
  for (const kind of ["avatar", "banner", "cover"]) assert.ok(isMediaPath(`/media/${kind}/0b8f6f0e-1f7a-4c1c-9d56-0d8f5f8a2a11.webp`), kind);
  for (const path of ["https://evil.example/media/avatar/0b.webp", "//evil.example/x.webp", "@evil.example/media/avatar/0b.webp", "/media/avatar/../../x.webp"])
    assert.ok(!isMediaPath(path));
});

test("a large picture becomes text without losing a byte", () => {
  const bytes = Uint8Array.from({ length: 100_000 }, (_, index) => index % 251);
  const uri = dataUri(bytes);
  assert.ok(uri.startsWith("data:image/webp;base64,"));
  assert.deepEqual(new Uint8Array(Buffer.from(uri.split(",")[1], "base64")), bytes);
});

test("a picture that is gone stays empty; a server error is a failure to try again", () => {
  assert.equal(noPicture(404), null);
  assert.equal(noPicture(403), null);
  for (const status of [429, 500, 503]) assert.throws(() => noPicture(status), { key: "profile:loadFailed" });
  assert.deepEqual([0, 1, 2].map(retryPicture), [true, true, false]);
});

const saved = { display_name: "Aina", bio: "", profile_location_id: null };

test("the location is optional and can be cleared", () => {
  assert.deepEqual(editSchema.parse(saved), saved);
  assert.equal(editSchema.parse({ ...saved, profile_location_id: "pj" }).profile_location_id, "pj");
  assert.deepEqual(profilePatch(saved, { profile_location_id: true }), { profile_location_id: null });
});

test("only what the user changed is sent", () => {
  assert.deepEqual(profilePatch({ ...saved, bio: "Hi", profile_location_id: "pj" }, { bio: true, display_name: false }), { bio: "Hi" });
  assert.deepEqual(profilePatch(saved, {}), {});
});

test("a picture is read with the login and never saved on the phone", () => {
  const auth = { headers: { Authorization: "Bearer token" }, credentials: "omit" };
  assert.deepEqual(unsaved(auth), { headers: { Authorization: "Bearer token", "Cache-Control": "no-store" }, credentials: "omit" });
  assert.deepEqual(auth.headers, { Authorization: "Bearer token" });
  const source = readFileSync(new URL("../../frontend/mobile/src/l4-features/profile/api.ts", import.meta.url), "utf8");
  assert.match(source, /fetch\(.*path.*unsaved\(auth\)\)/);
});
