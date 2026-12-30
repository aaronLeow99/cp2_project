// An activity's photo (ADR 0031): what stands in for it, who sees it, and how many are read at a time.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { cutProblem, invitedPreview, isTooLate, refusal, shownPhoto, turns } from "../../frontend/mobile/src/l4-features/photo/photo.ts";
import { AppError } from "../../frontend/mobile/src/lib/errors.ts";

const ADDRESS = "/media/cover/0b8f6f0e-1f7a-4c1c-9d56-0d8f5f8a2a11.webp";
const PICTURE = "data:image/webp;base64,AAAA";

test("star dust stands in while a photo is read, and the star pattern when there is none or it cannot be read", () => {
  assert.equal(shownPhoto(null, undefined, 0), null);
  assert.equal(shownPhoto(undefined, undefined, 0), null);
  assert.equal(shownPhoto(ADDRESS, undefined, 0), undefined);
  assert.equal(shownPhoto(ADDRESS, undefined, 1), null);
  assert.equal(shownPhoto(ADDRESS, null, 0), null);
});

test("a photo that comes at a later try takes the place of the star pattern", () => {
  assert.equal(shownPhoto(ADDRESS, PICTURE, 0), PICTURE);
  assert.equal(shownPhoto(ADDRESS, PICTURE, 2), PICTURE);
});

test("a photo that is gone from the activity does not show from memory", () => {
  assert.equal(shownPhoto(null, PICTURE, 0), null);
});

test("an invitation to an invite-only activity has a photo only for people with a place", () => {
  const seen = (role, visibility = "invite_only") =>
    invitedPreview({ id: "a", visibility, cover_url: ADDRESS, viewer: role && { role, actions: [], join_blocked: null, rsvp: null } }).cover_url;
  assert.equal(seen("visitor"), null);
  assert.equal(seen(null), null);
  for (const role of ["host", "member", "waitlisted", "offered"]) assert.equal(seen(role), ADDRESS, role);
  for (const visibility of ["unlisted", "public"]) assert.equal(seen("visitor", visibility), ADDRESS, visibility);
});

/** Tasks that end when the test says so. */
function tasks(inTurn, count) {
  const started = [];
  const end = [];
  const done = Array.from({ length: count }, (_, index) =>
    inTurn(() => {
      started.push(index);
      return new Promise((resolve, reject) => (end[index] = { resolve: () => resolve(index), reject }));
    }),
  );
  return { started, end, done };
}
const settled = () => new Promise((resolve) => setImmediate(resolve));

test("photos are read a few at a time, first come first served", async () => {
  const { started, end, done } = tasks(turns(3), 6);
  await settled();
  assert.deepEqual(started, [0, 1, 2]);
  end[1].resolve();
  await settled();
  assert.deepEqual(started, [0, 1, 2, 3]);
  end[0].resolve();
  end[2].resolve();
  await settled();
  assert.deepEqual(started, [0, 1, 2, 3, 4, 5]);
  for (const index of [3, 4, 5]) end[index].resolve();
  assert.deepEqual(await Promise.all(done), [0, 1, 2, 3, 4, 5]);
});

test("a photo that fails makes room for the next one, and a place that was free stays free", async () => {
  const inTurn = turns(1);
  const { started, end, done } = tasks(inTurn, 2);
  await settled();
  assert.deepEqual(started, [0]);
  const failed = assert.rejects(done[0], /gone/);
  end[0].reject(new Error("gone"));
  await failed;
  await settled();
  assert.deepEqual(started, [0, 1]);
  end[1].resolve();
  assert.equal(await done[1], 1);
  assert.equal(await inTurn(async () => "again"), "again");
});

test("a part over 5 MiB or 24 megapixels is refused before it is sent, and a PNG says so", () => {
  const MIB = 1024 ** 2;
  const part = (changes) => cutProblem({ size: 2 * MIB, width: 4032, height: 2268, png: false, ...changes });
  assert.equal(part({}), null);
  assert.equal(part({ size: 5 * MIB }), null);
  assert.equal(part({ size: 5 * MIB + 1 }), "app:photo.partTooLarge");
  assert.equal(part({ width: 6000, height: 4000 }), null);
  assert.equal(part({ width: 6001, height: 4000 }), "app:photo.partTooLarge");
  assert.equal(part({ png: true }), null);
  assert.equal(part({ png: true, size: 5 * MIB + 1 }), "app:photo.pngTooLarge");
});

test("a refused photo says why, and only a started or cancelled activity ends the try", () => {
  assert.deepEqual([409, 413, 415, 422, 429, 503].map(refusal), ["closed", "unusable", "unusable", "unusable", "tooOften", "failed"].map((key) => `activity:photo.${key}`));
  assert.equal(isTooLate(new AppError(refusal(409))), true);
  assert.equal(isTooLate(new AppError(refusal(429))), false);
  assert.equal(isTooLate(new Error("offline")), false);
});

test("the App's own photo texts exist in en, zh-CN and ms", () => {
  const texts = (locale) => JSON.parse(readFileSync(new URL(`../../frontend/shared/i18n/${locale}/app.json`, import.meta.url), "utf8")).photo;
  for (const locale of ["en", "zh-CN", "ms"]) {
    assert.deepEqual(Object.keys(texts(locale)), ["partTooLarge", "pngTooLarge"], locale);
    assert.match(texts(locale).pngTooLarge, /PNG.*JPEG/s, locale);
  }
});
