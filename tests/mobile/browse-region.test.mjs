// The browse region of Home and Explore (ADR 0027): its name, the picker's rows and what a change does.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

import { regionIsEmpty, regionName, regionRows, startState } from "../../frontend/mobile/src/l4-features/discovery/browse-region.ts";
import { activityKeys, showNewRegion } from "../../frontend/mobile/src/l4-features/discovery/keys.ts";

const { InfiniteQueryObserver, QueryClient, QueryObserver } = createRequire(new URL("../../frontend/mobile/package.json", import.meta.url))("@tanstack/react-query");

const regions = [
  { id: "my", name: "Malaysia", level: "country", parent_id: null, sort_order: 10 },
  { id: "joh", name: "Johor", level: "state", parent_id: "my", sort_order: 30 },
  { id: "sel", name: "Selangor", level: "state", parent_id: "my", sort_order: 20 },
  { id: "sub", name: "Subang Jaya", level: "area", parent_id: "sel", sort_order: 30 },
  { id: "pj", name: "Petaling Jaya", level: "area", parent_id: "sel", sort_order: 10 },
];
const brief = (rows) => rows.map(({ id, current, opens }) => [id, ...(current ? ["current"] : []), ...(opens ? ["opens"] : [])]);

test("the region is named with its state; no saved region is all of Malaysia", () => {
  assert.deepEqual(regionName(null, regions), { kind: "malaysia" });
  assert.deepEqual(regionName("my", regions), { kind: "malaysia" });
  assert.deepEqual(regionName("sel", regions), { kind: "region", short: "Selangor", full: "Selangor" });
  assert.deepEqual(regionName("pj", regions), { kind: "region", short: "Petaling Jaya", full: "Petaling Jaya, Selangor" });
});

test("a region that is not known yet is not named, rather than called Malaysia", () => {
  assert.equal(regionName(undefined, regions), null);
  assert.equal(regionName("gone", regions), null);
  assert.equal(regionName("pj", []), null);
});

test("the picker lists all of Malaysia, then every state; one without areas is a choice itself", () => {
  assert.deepEqual(brief(regionRows(null, regions, null)), [[null, "current"], ["sel", "opens"], ["joh"]]);
  assert.deepEqual(brief(regionRows("my", regions, null)), [[null, "current"], ["sel", "opens"], ["joh"]]);
  assert.deepEqual(brief(regionRows("joh", regions, null)), [[null], ["sel", "opens"], ["joh", "current"]]);
  assert.deepEqual(brief(regionRows("pj", regions, null)), [[null], ["sel", "current", "opens"], ["joh"]]);
});

test("a state lists the whole state, then its areas in order", () => {
  assert.deepEqual(brief(regionRows("pj", regions, "sel")), [["sel"], ["pj", "current"], ["sub"]]);
  assert.deepEqual(brief(regionRows("sel", regions, "sel")), [["sel", "current"], ["pj"], ["sub"]]);
  assert.equal(regionRows("sel", regions, "sel")[0].kind, "wholeState");
});

test("nothing is marked while the saved region is unknown", () => {
  assert.ok(regionRows(undefined, regions, null).every(({ current }) => !current));
});

test("the picker opens where the saved region is", () => {
  assert.equal(startState("pj", regions), "sel");
  assert.equal(startState("sel", regions), "sel");
  for (const saved of ["joh", "my", null, undefined, "gone"]) assert.equal(startState(saved, regions), null, String(saved));
});

test("an empty region is told apart from one with nothing for the interests", () => {
  assert.equal(regionIsEmpty([]), true);
  assert.equal(regionIsEmpty([{ items: [] }]), true);
  assert.equal(regionIsEmpty([{ items: [] }, { items: [{}] }]), false);
  assert.equal(regionIsEmpty(undefined), false);
});

test("a new region empties and reads Home and Explore again, and leaves the other lists", async () => {
  const client = new QueryClient();
  const regional = [activityKeys.recommendations, activityKeys.homeSections(6), activityKeys.browse({ browse: true }, 20), activityKeys.browseCount({ browse: true })];
  const others = [["activities", "calendar", "2027-01"], ["activities", "hosted", true, "now"], activityKeys.detail("a1"), ["rsvps", "upcoming", 3]];
  for (const queryKey of [...regional, ...others]) client.setQueryData(queryKey, "old region");
  // Home is open and its list answers; Explore was opened before and is not on the screen.
  let answer;
  const home = new QueryObserver(client, { queryKey: activityKeys.recommendations, staleTime: 600_000, queryFn: () => new Promise((resolve) => (answer = resolve)) });
  const stop = home.subscribe(() => {});
  try {
    showNewRegion(client);
    assert.deepEqual(regional.map((queryKey) => client.getQueryData(queryKey)), regional.map(() => undefined));
    assert.deepEqual(others.map((queryKey) => client.getQueryData(queryKey)), others.map(() => "old region"));
    while (!answer) await new Promise((resolve) => setImmediate(resolve));
    answer("new region");
    while (client.isFetching()) await new Promise((resolve) => setImmediate(resolve));
    assert.equal(client.getQueryData(activityKeys.recommendations), "new region");
  } finally {
    stop();
    client.clear();
  }
});

test("Explore keeps its last list while a changed filter loads, but never one of another region", async () => {
  const client = new QueryClient();
  const answers = [];
  /** As `useActivityFeed` asks on every render. */
  const options = (filters) => ({
    queryKey: activityKeys.browse(filters, 20),
    queryFn: () => new Promise((resolve) => answers.push(resolve)),
    initialPageParam: undefined,
    getNextPageParam: () => undefined,
    placeholderData: (previous) => previous,
  });
  const all = { browse: true };
  const beginners = { browse: true, level: "beginner" };
  const explore = new InfiniteQueryObserver(client, options(all));
  const stop = explore.subscribe(() => {});
  const shown = () => explore.getCurrentResult().data?.pages[0];
  const answered = async (value) => {
    while (answers.length === 0) await new Promise((resolve) => setImmediate(resolve));
    answers.shift()(value);
    await new Promise((resolve) => setTimeout(resolve, 20));
  };
  try {
    await answered("old region");
    explore.setOptions(options(beginners));
    assert.equal(shown(), "old region");
    assert.equal(explore.getCurrentResult().isPlaceholderData, true);
    // The region changes before the filter's list arrives; its new name renders the page again.
    showNewRegion(client);
    explore.setOptions(options(beginners));
    assert.equal(shown(), undefined);
    assert.equal(explore.getCurrentResult().isPending, true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    answers.splice(0, answers.length - 1);
    await answered("new region, beginners");
    assert.equal(shown(), "new region, beginners");
    explore.setOptions(options(all));
    assert.notEqual(shown(), "old region");
  } finally {
    stop();
    client.clear();
  }
});

test("the region texts exist in en, zh-CN and ms, with their placeholder", () => {
  const read = (locale) => JSON.parse(readFileSync(new URL(`../../frontend/shared/i18n/${locale}/app.json`, import.meta.url), "utf8"));
  const names = Object.keys(read("en").region);
  assert.ok(names.length >= 8);
  for (const locale of ["en", "zh-CN", "ms"]) {
    const { region, onboarding, pins } = read(locale);
    assert.deepEqual(Object.keys(region), names, locale);
    for (const key of ["current", "activitiesIn", "empty", "emptyInterests"]) assert.match(region[key], /\{\{region\}\}/, `${locale} ${key}`);
    for (const text of [...Object.values(region), onboarding.intro, pins.description]) assert.ok(text.trim());
  }
});
