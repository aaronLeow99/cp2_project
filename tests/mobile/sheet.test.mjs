// When a dragged sheet closes, and when it goes back up.
import assert from "node:assert/strict";
import { test } from "node:test";

import { dragCloses, goesBackUp } from "../../frontend/mobile/src/l2-compositions/sheet-drag.ts";

test("a long or a fast drag closes, a short slow one does not", () => {
  assert.equal(dragCloses(500, 0, 1_000), true);
  assert.equal(dragCloses(50, 900, 1_000), true);
  assert.equal(dragCloses(300, 200, 1_000), false);
});

test("a sheet that may not close, such as while it saves, goes back up", () => {
  assert.equal(goesBackUp(1, true), true);
  assert.equal(goesBackUp(1, false), false);
  assert.equal(goesBackUp(0, true), false);
});
