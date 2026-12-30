// The app shell (owner requirement, 2026-12-22): the five tabs in the owner's order, the edge-swipe
// drawer, the full-screen sign-in stack, and the avatar's initials.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { initialsOf } from "../../frontend/mobile/src/l1-controls/initials.ts";

const read = (path) => readFileSync(new URL(`../../frontend/mobile/src/app/${path}`, import.meta.url), "utf8");

test("the bottom tabs are Home, Explore, Create, Notifications, Chat, in that order", () => {
  const names = [...read("(app)/(drawer)/(tabs)/_layout.tsx").matchAll(/<Tabs\.Screen\s+name="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(names, ["home", "explore", "create", "notifications", "chat"]);
});

test("a tab page exists for each tab and Search is not a separate route", () => {
  for (const name of ["home", "explore", "create", "notifications", "chat"]) {
    assert.ok(read(`(app)/(drawer)/(tabs)/${name}.tsx`).length > 0, name);
  }
  assert.throws(() => read("(app)/search.tsx"));
});

test("the drawer's swipe zone reaches past the system back gesture's 24 dp but stays narrow", () => {
  const width = Number(/swipeEdgeWidth:\s*(\d+)/.exec(read("(app)/(drawer)/_layout.tsx"))?.[1]);
  assert.ok(width > 24 && width <= 72, `swipe zone ${width}`);
});

test("only the signed-out stack hides the status bar", () => {
  assert.match(read("(auth)/_layout.tsx"), /<StatusBar hidden \/>/);
  assert.doesNotMatch(read("_layout.tsx"), /StatusBar hidden/);
  assert.doesNotMatch(read("(app)/_layout.tsx"), /StatusBar hidden/);
});

test("initials: first and last word, one for a single word, ? for none", () => {
  assert.equal(initialsOf("Aina Rahman"), "AR");
  assert.equal(initialsOf("aina"), "A");
  assert.equal(initialsOf("Aina binti Rahman"), "AR");
  assert.equal(initialsOf("  "), "?");
  assert.equal(initialsOf("林 小明"), "林小");
});
