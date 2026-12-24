// The connection check (A1.08): when it counts as lost, when it is back, and that it repeats.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

import { Connection } from "../../frontend/mobile/src/lib/connection.ts";
import { notify, useToasts } from "../../frontend/mobile/src/lib/toast-store.ts";
import { parsePreferences } from "../../frontend/mobile/src/lib/preferences.ts";

let connection, up, probes, returns;

const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout"] });
  connection = new Connection();
  up = false;
  probes = 0;
  returns = 0;
  connection.onReturn(() => returns++);
  connection.start(async () => {
    probes++;
    if (!up) throw new Error("no answer");
  });
});

test("one request without an answer is not a lost connection when the server still answers", async () => {
  up = true;
  connection.failed();
  await settle();
  assert.equal(connection.lost(), false);
  assert.equal(probes, 1);
  assert.equal(returns, 0);
});

test("it is lost when the check fails too, and is checked again until it is back", async () => {
  connection.failed();
  connection.failed();
  await settle();
  assert.equal(connection.lost(), true);
  assert.equal(probes, 1);
  mock.timers.tick(3_000);
  await settle();
  assert.equal(probes, 2);
  up = true;
  mock.timers.tick(5_000);
  await settle();
  assert.equal(connection.lost(), false);
  assert.equal(returns, 1);
  mock.timers.tick(60_000);
  await settle();
  assert.equal(probes, 3);
});

test("any answer to the app's own requests ends it at once", async () => {
  connection.failed();
  await settle();
  connection.answered();
  assert.equal(connection.lost(), false);
  connection.answered();
  assert.equal(returns, 1);
  mock.timers.tick(60_000);
  await settle();
  assert.equal(probes, 1);
});

test("nothing is checked in the background; coming back checks at once", async () => {
  connection.failed();
  await settle();
  connection.setForeground(false);
  mock.timers.tick(60_000);
  await settle();
  assert.equal(probes, 1);
  up = true;
  connection.setForeground(true);
  await settle();
  assert.equal(probes, 2);
  assert.equal(connection.lost(), false);
});

test("listeners hear each change once, and a report before the start changes nothing", async () => {
  let changes = 0;
  connection.subscribe(() => changes++);
  connection.failed();
  await settle();
  mock.timers.tick(3_000);
  await settle();
  assert.equal(changes, 1);
  const idle = new Connection();
  idle.failed();
  await settle();
  assert.equal(idle.lost(), false);
});

test("the preferences saved on the phone are read back, and anything else is ignored", () => {
  assert.deepEqual(parsePreferences('{"locale":"ms","theme":"dark"}'), { locale: "ms", theme: "dark" });
  assert.deepEqual(parsePreferences('{"locale":"fr","theme":"sepia"}'), { locale: null, theme: "system" });
  assert.equal(parsePreferences("not json"), null);
  assert.equal(parsePreferences("null"), null);
});

test("only the message that is no longer true is withdrawn", () => {
  notify("error", "No connection");
  notify("error", "Could not save");
  useToasts.getState().withdraw("No connection");
  assert.deepEqual(useToasts.getState().items.map(({ message }) => message), ["Could not save"]);
  useToasts.getState().clear();
});
