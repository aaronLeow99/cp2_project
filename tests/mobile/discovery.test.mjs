import assert from "node:assert/strict";
import { test } from "node:test";

import { discoveryFilters, venueDirections } from "../../frontend/mobile/src/features/discovery/filters.ts";
import { formatActivityFee } from "../../frontend/mobile/src/features/discovery/fee.ts";

const now = new Date("2026-12-06T04:00:00Z");
const near = { hours: null, radiusKm: 5, latitude: "3.1376", longitude: "101.6852" };

test("time filters convert a rolling window to UTC and keep the default open", () => {
  assert.deepEqual(discoveryFilters({ ...near, radiusKm: null }, now), {});
  assert.deepEqual(discoveryFilters({ ...near, radiusKm: null, hours: 24 }, now), {
    from_at: "2026-12-06T04:00:00.000Z",
    until_at: "2026-12-07T04:00:00.000Z",
  });
});

test("distance filters send a complete rounded reference point and metre radius", () => {
  assert.deepEqual(discoveryFilters(near, now), { latitude: 3.14, longitude: 101.69, radius_m: 5000 });
  assert.deepEqual(discoveryFilters({ ...near, latitude: "0", longitude: "-180" }, now), {
    latitude: 0,
    longitude: -180,
    radius_m: 5000,
  });
  for (const latitude of ["", "  ", "90.001", "Infinity", "0x10", "3.2 north"]) {
    assert.throws(() => discoveryFilters({ ...near, latitude }, now), /reference point/);
  }
});

test("map links send the venue destination alone to each provider", () => {
  const [google, waze] = venueDirections({ latitude: -3.25, longitude: 101.68 }).map(({ url }) => new URL(url));
  assert.equal(google.origin + google.pathname, "https://www.google.com/maps/dir/");
  assert.deepEqual(Object.fromEntries(google.searchParams), {
    api: "1", destination: "-3.25,101.68", dir_action: "navigate",
  });
  assert.equal(waze.origin + waze.pathname, "https://waze.com/ul");
  assert.deepEqual(Object.fromEntries(waze.searchParams), { ll: "-3.25,101.68", navigate: "yes" });
});

test("activity fee uses the currency's minor unit and labels zero as free", () => {
  for (const [currency, amount] of [["MYR", 12.34], ["JPY", 1234], ["KWD", 1.234]]) {
    const expected = new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
    assert.equal(formatActivityFee(1234, currency, "en-US"), expected);
  }
  assert.equal(formatActivityFee(0, "MYR", "en-US"), "Free");
});
