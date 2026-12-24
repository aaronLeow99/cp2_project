// The join and accept rules of the web's useRsvpAction (T-W3.02; owner, 2026-12-23), against the
// app's copy: one key per attempt, never a guess about the viewer's place.
import assert from "node:assert/strict";
import { test } from "node:test";

import { AppError } from "../../frontend/shared/i18n/src/keys.ts";
import { heldPlace, RsvpAttempts } from "../../frontend/mobile/src/l4-features/rsvp/attempts.ts";
import { RsvpFailure } from "../../frontend/mobile/src/l4-features/rsvp/failure.ts";

const later = () => new Date(Date.now() + 60_000).toISOString();
const earlier = () => new Date(Date.now() - 60_000).toISOString();
const place = (status, offer_expires_at = null) => ({ status, offer_expires_at });
const fails = (key) => (error) => error instanceof AppError && error.key === key;

/** Attempts whose requests answer from a list; `keys` records the key each request carried. */
function setup(answers, own = async () => place("confirmed")) {
  let made = 0;
  const keys = [];
  const attempts = new RsvpAttempts(() => `key-${++made}`, own);
  const send = async (key) => {
    keys.push(key);
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { keys, run: (action = "join") => attempts.run(action, send) };
}
const lost = () => new RsvpFailure("errors:network.unreachable", undefined, true);

test("a join stands as confirmed, waitlisted or an open offer; an accept only as confirmed", () => {
  for (const held of [place("confirmed"), place("waitlisted"), place("offered", later())]) {
    assert.equal(heldPlace("join", held), held);
  }
  assert.throws(() => heldPlace("accept", place("waitlisted")), fails("errors:rsvp.stillWaitlisted"));
  assert.throws(() => heldPlace("accept", place("offered", later())), fails("errors:rsvp.offerOpen"));
  assert.throws(() => heldPlace("join", place("offered", earlier())), fails("errors:rsvp.notIn"));
  assert.throws(() => heldPlace("join", place("cancelled")), fails("errors:rsvp.notIn"));
  assert.throws(() => heldPlace("join", null), fails("errors:rsvp.notIn"));
});

test("a retry after no clear answer reuses the key and reads the viewer's own place", async () => {
  const { keys, run } = setup([lost(), place("confirmed")], async () => place("waitlisted"));
  await assert.rejects(run(), fails("errors:network.unreachable"));
  assert.equal((await run()).status, "waitlisted");
  assert.deepEqual(keys, ["key-1", "key-1"]);
});

test("a clear answer ends the attempt: the next press has a new key", async () => {
  const { keys, run } = setup([new RsvpFailure("errors:rsvp.full", "ACTIVITY_FULL"), place("confirmed"), place("confirmed")]);
  await assert.rejects(run(), fails("errors:rsvp.full"));
  await run();
  await run();
  assert.deepEqual(keys, ["key-1", "key-2", "key-3"]);
});

test("a retry whose own place cannot be read asks to check, and never says joined", async () => {
  const { run } = setup([lost(), place("confirmed")], async () => {
    throw new Error("offline");
  });
  await assert.rejects(run());
  await assert.rejects(run(), fails("errors:rsvp.checkPlace"));
});

test("a key the server saw with another body is not resent with a new one", async () => {
  const { keys, run } = setup([lost(), new RsvpFailure("errors:rsvp.failed", "VALIDATION_FAILED"), new RsvpFailure("errors:rsvp.retryChanged", "IDEMPOTENCY_CONFLICT")]);
  await assert.rejects(run());
  await assert.rejects(run(), fails("errors:rsvp.retryChanged"));
  await assert.rejects(run(), fails("errors:rsvp.retryChanged"));
  assert.deepEqual(keys, ["key-1", "key-1", "key-2"]);
});

test("a first VALIDATION_FAILED is the request's own fault", async () => {
  const { run } = setup([new RsvpFailure("errors:rsvp.failed", "VALIDATION_FAILED")]);
  await assert.rejects(run(), fails("errors:rsvp.failed"));
});

test("join and accept keep separate keys", async () => {
  const { keys, run } = setup([lost(), place("confirmed")]);
  await assert.rejects(run("join"));
  await run("accept");
  assert.deepEqual(keys, ["key-1", "key-2"]);
});
