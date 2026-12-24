// Shared links and invitations (A1.04, D-39): what is copied, what opens the app, and who may
// continue an invitation.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { redirectSystemPath } from "../../frontend/mobile/src/app/+native-intent.ts";
import { clearInvite, currentInvite, rememberRedeemed, screenKey, stashInvite, waitingInvite } from "../../frontend/mobile/src/l4-features/invites/pending.ts";
import { joinFromInvite } from "../../frontend/mobile/src/l4-features/rsvp/attempts.ts";
import { RsvpFailure } from "../../frontend/mobile/src/l4-features/rsvp/failure.ts";
import { activityLink, canShare, inviteLink, parseActivityLink } from "../../frontend/mobile/src/l4-features/share/links.ts";

const slug = "Ab3dE6gH9j";

test("the copied links are the web's share links", () => {
  assert.equal(activityLink("https://gatherx.example/", slug), `https://gatherx.example/share/activity/${slug}`);
  assert.equal(inviteLink("https://gatherx.example", slug, "tok_1-a"), `https://gatherx.example/share/activity/${slug}#invite=tok_1-a`);
  assert.deepEqual(parseActivityLink(inviteLink("https://gatherx.example", slug, "tok_1-a")), { slug, token: "tok_1-a" });
});

test("only a public or unlisted activity that has not ended is shared with a plain link", () => {
  const open = { status: "published", visibility: "unlisted", ends_at: "2027-01-08T16:00:00Z" };
  const now = new Date("2027-01-08T15:00:00Z");
  assert.equal(canShare(open, now), true);
  assert.equal(canShare({ ...open, visibility: "invite_only" }, now), false);
  assert.equal(canShare({ ...open, status: "cancelled" }, now), false);
  assert.equal(canShare(open, new Date(open.ends_at)), false);
});

test("a link becomes a route without its invitation", () => {
  assert.equal(redirectSystemPath({ path: `gatherx://a/${slug}#invite=secret`, initial: true }), `/activities/${slug}?source=share_link`);
  const entry = currentInvite(slug, "me");
  assert.equal(entry.token, "secret");
  clearInvite(entry);
  assert.equal(redirectSystemPath({ path: `gatherx://a/${slug}`, initial: false }), `/activities/${slug}?source=share_link`);
  assert.equal(currentInvite(slug, "me"), undefined);
});

test("other links are left alone, and a malformed invitation is dropped", () => {
  for (const path of ["gatherx://expo-development-client/?url=x", "/home", "gatherx://a/short", `gatherx://u/${slug}`])
    assert.equal(redirectSystemPath({ path, initial: false }), path);
  assert.equal(parseActivityLink(`gatherx://a/${slug}#invite=bad%20token`).token, null);
});

test("an invitation waits for sign-in, then belongs to whoever redeemed it", () => {
  stashInvite(slug, "t1");
  assert.equal(waitingInvite(), slug);
  assert.equal(currentInvite("Other12345", "me"), undefined);
  rememberRedeemed(currentInvite(slug, "me"), "me");
  assert.equal(waitingInvite(), undefined);
  assert.equal(currentInvite(slug, "me").token, "t1");
  assert.equal(currentInvite(slug, "someone-else"), undefined);
  assert.equal(currentInvite(slug, "me"), undefined);
});

test("the activity screen starts again for another activity or account, and only then", () => {
  const key = screenKey(slug, "mei");
  assert.equal(screenKey(slug, "mei"), key);
  assert.notEqual(screenKey("Zz9yX8wV7u", "mei"), key);
  assert.notEqual(screenKey(slug, "alex"), key);
  assert.notEqual(screenKey(slug, undefined), key);
  // Started again for another account, it does not get the first one's invitation.
  stashInvite(slug, "token");
  rememberRedeemed(currentInvite(slug, "mei"), "mei");
  assert.equal(currentInvite(slug, "alex"), undefined);
});

test("an invitation ends after an hour, and ending an old one keeps a newer one", (context) => {
  context.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  stashInvite(slug, "t2");
  const old = currentInvite(slug, "me");
  stashInvite("Other12345", "t3");
  clearInvite(old);
  assert.equal(waitingInvite(), "Other12345");
  context.mock.timers.tick(3_600_000);
  assert.equal(waitingInvite(), undefined);
});

const place = (status) => ({ status, offer_expires_at: null });
async function joinWith(answer, own = null) {
  const told = [];
  const send = async () => {
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const result = await joinFromInvite(send, async () => own, (joined, refusal) => told.push([joined?.status ?? null, refusal])).catch((cause) => cause);
  return { result, told };
}

test("a join that holds a place ends the invitation's preview", async () => {
  assert.deepEqual((await joinWith(place("confirmed"))).told, [["confirmed", undefined]]);
  assert.deepEqual((await joinWith(place("waitlisted"))).told, [["waitlisted", undefined]]);
});

test("a refused join ends it only when an earlier join left a place", async () => {
  const conflict = new RsvpFailure("errors:rsvp.failed", "RSVP_INVALID_TRANSITION");
  assert.deepEqual((await joinWith(conflict, place("confirmed"))).told, [[null, conflict]]);
  assert.deepEqual((await joinWith(conflict)).told, []);
  assert.deepEqual((await joinWith(new RsvpFailure("errors:rsvp.failed", "INVITE_EXPIRED"), place("confirmed"))).told, []);
  assert.deepEqual((await joinWith(new RsvpFailure("errors:network.unreachable", undefined, true), place("confirmed"))).told, []);
});

test("the app writes to the clipboard in one place and never reads it", () => {
  const root = fileURLToPath(new URL("../../frontend/mobile/src", import.meta.url));
  const users = readdirSync(root, { recursive: true })
    .filter((name) => /\.tsx?$/.test(name))
    .filter((name) => readFileSync(join(root, name), "utf8").includes("expo-clipboard"));
  assert.deepEqual(users.map((name) => name.replaceAll("\\", "/")), ["lib/clipboard.ts"]);
  assert.doesNotMatch(readFileSync(join(root, "lib/clipboard.ts"), "utf8"), /\b(get|has)\w*Async|addClipboardListener/);
});
