// The web's movePin test case (PinsDialog.test.tsx) and the dialog's pin rules, run against the
// mobile copy.
import assert from "node:assert/strict";
import { test } from "node:test";

import { addInterest, movePin, removeInterest, rowRules, togglePin, validPins } from "../../frontend/mobile/src/l4-features/discovery/pins.ts";

test("movePin swaps with the neighbour and ignores moves past either end", () => {
  assert.deepEqual(movePin(["a", "b", "c"], 2, -1), ["a", "c", "b"]);
  assert.deepEqual(movePin(["a", "b", "c"], 0, 1), ["b", "a", "c"]);
  assert.deepEqual(movePin(["a", "b", "c"], 0, -1), ["a", "b", "c"]);
  assert.deepEqual(movePin(["a", "b", "c"], 2, 1), ["a", "b", "c"]);
});

test("movePin does not change its input", () => {
  const ids = ["a", "b"];
  movePin(ids, 0, 1);
  assert.deepEqual(ids, ["a", "b"]);
});

test("togglePin adds at the end and removes", () => {
  assert.deepEqual(togglePin(["a"], "b"), ["a", "b"]);
  assert.deepEqual(togglePin(["a", "b"], "a"), ["b"]);
});

test("addInterest adds a category once", () => {
  const interests = [{ category_id: "a" }];
  assert.deepEqual(addInterest(interests, "a"), interests);
  assert.deepEqual(addInterest(interests, "b"), [...interests, { category_id: "b" }]);
});

test("removeInterest drops the interest and its pin", () => {
  const interests = [
    { category_id: "a" },
    { category_id: "b" },
  ];
  assert.deepEqual(removeInterest(interests, ["a", "b"], "a"), { interests: [interests[1]], pins: ["b"] });
});

test("only pins that are interests count as valid", () => {
  assert.deepEqual(validPins(["a", "x"], [{ category_id: "a" }]), ["a"]);
});

test("a category must be an interest and needs a free slot to be pinned", () => {
  const interests = [
    { category_id: "a" },
    { category_id: "b" },
    { category_id: "c" },
    { category_id: "d" },
  ];
  assert.equal(rowRules("e", ["a"], interests).pinDisabled, true); // not an interest
  assert.equal(rowRules("d", ["a", "b"], interests).pinDisabled, false);
  assert.equal(rowRules("d", ["a", "b", "c"], interests).pinDisabled, true); // three pinned
  assert.equal(rowRules("c", ["a", "b", "c"], interests).pinDisabled, false); // can unpin
});

test("the last pin cannot be unpinned or removed", () => {
  const interests = [
    { category_id: "a" },
    { category_id: "b" },
  ];
  const only = rowRules("a", ["a"], interests);
  assert.equal(only.lastPin, true);
  assert.equal(only.pinDisabled, true);
  assert.equal(only.removeDisabled, true);
  // A pin that is not an interest does not count: the other one is the last valid pin.
  assert.equal(rowRules("a", ["a", "x"], interests).lastPin, true);
  assert.equal(rowRules("b", ["a"], interests).removeDisabled, false);
});

test("the only interest cannot be removed", () => {
  assert.equal(rowRules("a", [], [{ category_id: "a" }]).removeDisabled, true);
});
