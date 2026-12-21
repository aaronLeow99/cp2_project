import assert from "node:assert/strict";
import { test } from "node:test";

import { resolveArea } from "../../frontend/mobile/src/l4-features/discovery/area-filter.ts";

const regions = [
  { id: "sel", name: "Selangor", level: "state", parent_id: null, sort_order: 2 },
  { id: "pj", name: "Petaling Jaya", level: "area", parent_id: "sel", sort_order: 1 },
];

test("no choice means the home area, labelled with the state and the area", () => {
  const filter = resolveArea(null, regions, false, "pj");
  assert.equal(filter.areaId, "pj");
  assert.equal(filter.selected, "pj");
  assert.deepEqual(filter.label, { kind: "area", short: "Petaling Jaya", full: "Selangor · Petaling Jaya" });
});

test("all areas sends no area", () => {
  const filter = resolveArea("all", regions, false, "pj");
  assert.equal(filter.areaId, undefined);
  assert.equal(filter.selected, "all");
  assert.deepEqual(filter.label, { kind: "all" });
});

test("a state means all of that state", () => {
  const filter = resolveArea("sel", regions, false, "pj");
  assert.equal(filter.areaId, "sel");
  assert.deepEqual(filter.label, { kind: "state", name: "Selangor" });
});

test("an unknown region falls back to the home area at once", () => {
  assert.equal(resolveArea("gone", regions, false, "pj").areaId, "pj");
});

test("a named region waits for the regions to load, so no request carries an unchecked one", () => {
  const filter = resolveArea("sel", undefined, true, "pj");
  assert.equal(filter.ready, false);
  assert.equal(filter.label, null);
  assert.equal(resolveArea(null, undefined, true, "pj").ready, true);
});
