// The app's star drawings and coolicons are copies of the web's: the same activity has the same
// cluster on both, and the icon paths are unchanged (ui-spec 3.5, 7.2).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import * as app from "../../frontend/mobile/src/l0-foundations/stars.ts";
import * as web from "../../frontend/web/src/lib/stars.ts";

const read = (path) => readFileSync(new URL(`../../frontend/${path}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const IDS = Array.from({ length: 20 }, (_, index) => `00000000-0000-4000-8000-${index}`);

test("an activity's cluster and dust are the web's", () => {
  for (const id of IDS) {
    assert.deepEqual(app.starCluster(id), web.starCluster(id));
    assert.deepEqual(app.starDust(id), web.starDust(id));
  }
});

test("the duotone icons have the web's names and paths, with the MIT notice beside them", () => {
  const icons = (source) => Object.fromEntries([...source.matchAll(/export const (\w+) = (duotone\([\s\S]*?\n?\));/g)].map((m) => [m[1], m[2]]));
  const mine = icons(read("mobile/src/l0-foundations/coolicons.tsx"));
  assert.ok(Object.keys(mine).length >= 20);
  assert.deepEqual(mine, icons(read("web/src/components/icons/coolicons.tsx")));
  const licence = read("mobile/src/l0-foundations/COOLICONS-LICENSE.txt");
  assert.match(licence, /MIT License/);
  assert.match(licence, /Kryston Schwarze/);
});

test("every category icon key of the web has the same icon in the app", () => {
  const keys = (source) => [.../const ICONS[^{]*\{([\s\S]*?)\n\};/.exec(source)[1].matchAll(/^\s*"?([\w-]+)"?: (\w+),$/gm)].map((m) => [m[1], m[2]]);
  const mine = keys(read("mobile/src/l0-foundations/category-visual.ts"));
  assert.equal(mine.length, 12);
  assert.deepEqual(mine, keys(read("web/src/components/common/category-visual.ts")));
});
