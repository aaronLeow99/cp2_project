// The push credentials (A1.21) never get into Git: neither the hooks and CI (scripts/guard.mjs) nor Git itself
// (.gitignore) let them in.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));

/** guard.mjs runs a command when it is loaded, so another process loads it. */
function blocked(paths) {
  const code = `const { blockedFile } = await import(${JSON.stringify(new URL("../../scripts/guard.mjs", import.meta.url).href)});
    console.log(JSON.stringify(${JSON.stringify(paths)}.map(blockedFile)));`;
  const { stdout } = spawnSync(process.execPath, ["--input-type=module", "-e", code], { cwd: root, encoding: "utf8" });
  return JSON.parse(stdout);
}

const KEYS = [
  "gatherx-firebase-adminsdk-abc12-0123456789.json",
  "frontend/mobile/gatherx-firebase-adminsdk-abc12-0123456789 (2).json",
  "docs/Firebase-AdminSDK.json",
];

test("a Firebase private key is refused by the guard, wherever it is and whatever its number", () => {
  assert.deepEqual(blocked(KEYS), KEYS.map(() => "a service credential"));
});

test("the app's Firebase file is refused too, and other JSON files are not", () => {
  assert.deepEqual(blocked(["frontend/mobile/google-services.json", "frontend/mobile/app.json", "docs/firebase.json"]), ["a service credential", null, null]);
});

test("git ignores both files in every folder", () => {
  for (const path of [KEYS[0], KEYS[1], "google-services.json", "frontend/mobile/google-services.json"]) {
    const { status } = spawnSync("git", ["check-ignore", "--no-index", "--quiet", path], { cwd: root });
    assert.equal(status, 0, path);
  }
});
