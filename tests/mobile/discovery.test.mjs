import assert from "node:assert/strict";
import { test } from "node:test";

import { formatPrice } from "../../frontend/shared/i18n/src/format.ts";

test("activity fee shows as the web does and leaves zero to the free label", () => {
  // The same table as frontend/web/src/lib/format.test.ts: the app shares that file.
  for (const [minor, currency, shown] of [
    [0, "MYR", null],
    [1200, "MYR", "RM 12"],
    [1250, "MYR", "RM 12.50"],
    [5, "MYR", "RM 0.05"],
    [800, "SGD", "SGD 8"],
  ]) {
    assert.equal(formatPrice(minor, currency), shown, `${minor} ${currency}`);
  }
});

test("the join bar asks the level as the detail says, without the categories list", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../../frontend/mobile/src/l4-features/rsvp/RsvpBar.tsx", import.meta.url), "utf8");
  // A failed or pending categories request must not read as "asks no level" (#81 review).
  assert.match(source, /if \(activity\.asks_level\) openPicker\(mode\)/);
  assert.doesNotMatch(source, /useCategories/);
});
