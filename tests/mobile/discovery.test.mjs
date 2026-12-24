import assert from "node:assert/strict";
import { test } from "node:test";

import { venueDirections } from "../../frontend/mobile/src/l4-features/discovery/filters.ts";
import { formatPrice } from "../../frontend/shared/i18n/src/format.ts";

test("map links send the venue destination alone to each provider", () => {
  const [google, waze] = venueDirections({ latitude: -3.25, longitude: 101.68 }).map(({ url }) => new URL(url));
  assert.equal(google.origin + google.pathname, "https://www.google.com/maps/dir/");
  assert.deepEqual(Object.fromEntries(google.searchParams), {
    api: "1", destination: "-3.25,101.68", dir_action: "navigate",
  });
  assert.equal(waze.origin + waze.pathname, "https://waze.com/ul");
  assert.deepEqual(Object.fromEntries(waze.searchParams), { ll: "-3.25,101.68", navigate: "yes" });
});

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

test("the activity screen asks the level as the detail says, without the categories list", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../../frontend/mobile/src/app/(app)/activities/[id].tsx", import.meta.url), "utf8");
  // A failed or pending categories request must not read as "asks no level" (#81 review).
  assert.match(source, /asksLevel=\{activity\.asks_level\}/);
  assert.doesNotMatch(source, /useCategories/);
});
