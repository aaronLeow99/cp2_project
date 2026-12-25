// The notification list, the offer pop-up and the saved settings (A1.06): the rules without a screen.
import assert from "node:assert/strict";
import { test } from "node:test";

import { activityOnScreen, emptyState, knownKind, offerKey, offPage, openOffers } from "../../frontend/mobile/src/l4-features/notifications/inbox.ts";
import { withLocale } from "../../frontend/mobile/src/l4-features/settings/patch.ts";

const now = Date.parse("2027-01-08T10:00:00Z");
const offer = { id: "r1", version: 3, activity_id: "a1", status: "offered", offer_expires_at: "2027-01-08T10:30:00Z" };
const open = (rsvps, closed = []) => openOffers(rsvps, now, new Set(closed)).map(offerKey);

test("a kind this app does not know gets the general line", () => {
  assert.equal(knownKind("rsvp_offer"), "rsvp_offer");
  assert.equal(knownKind("a_kind_from_later"), "other");
});

test("only an offer that is still open is shown", () => {
  assert.deepEqual(open([offer]), ["r1:3"]);
  assert.deepEqual(open([{ ...offer, status: "waitlisted" }, { ...offer, status: "confirmed" }]), []);
  assert.deepEqual(open([{ ...offer, offer_expires_at: "2027-01-08T10:00:00Z" }, { ...offer, offer_expires_at: null }]), []);
});

test("closing an offer hides that offer, not the next one for the same activity", () => {
  assert.deepEqual(open([offer], ["r1:3"]), []);
  assert.deepEqual(open([{ ...offer, version: 5 }], ["r1:3"]), ["r1:5"]);
});

test("the activity's own screen is recognised, by id or slug, and no other", () => {
  assert.equal(activityOnScreen("/activities/friday-doubles-x1"), "friday-doubles-x1");
  assert.equal(activityOnScreen("/activities/a1/more"), null);
  assert.equal(activityOnScreen("/chat/a1"), null);
  assert.equal(activityOnScreen("/notifications"), null);
});

test("away from the activity, an uncertain accept says to open the activity", () => {
  assert.equal(offPage("errors:rsvp.checkPlace"), "errors:rsvp.checkPlaceOffPage");
  assert.equal(offPage("errors:rsvp.retryChanged"), "errors:rsvp.retryChangedOffPage");
  assert.equal(offPage("errors:rsvp.failed"), "errors:rsvp.failed");
});

test("the empty state of each tab", () => {
  assert.equal(emptyState("all", 20, 20, 0, false), null);
  assert.equal(emptyState("all", 0, 0, 0, false), "all");
  assert.equal(emptyState("unread", 0, 0, 0, false), "all");
  assert.equal(emptyState("unread", 5, 0, 0, false), "unread");
  assert.equal(emptyState("reminders", 0, 0, 2, false), "reminders");
});

test("Unread does not say everything is read while older pages may hold unread ones", () => {
  assert.equal(emptyState("unread", 20, 0, 2, true), null);
  assert.equal(emptyState("unread", 20, 0, 0, true), "unread");
});

test("the first save keeps the language on screen; later ones send only the change", () => {
  const saved = { email_notifications: true, locale: null, profile_visibility: "everyone", theme: "system" };
  assert.deepEqual(withLocale({ email_notifications: false }, saved, "ms"), { locale: "ms", email_notifications: false });
  assert.deepEqual(withLocale({ email_notifications: false }, { ...saved, locale: "en" }, "ms"), { email_notifications: false });
  assert.deepEqual(withLocale({ locale: "zh-CN" }, saved, "ms"), { locale: "zh-CN" });
  // All of Malaysia is null, and it is sent (ADR 0027).
  assert.deepEqual(withLocale({ browse_region_id: null }, { ...saved, locale: "en" }, "ms"), { browse_region_id: null });
});
