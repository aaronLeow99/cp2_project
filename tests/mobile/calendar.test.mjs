// The calendar's rules (A1.07): what is on, on which Malaysia day, and the Google Calendar link.
import assert from "node:assert/strict";
import { test } from "node:test";

import { activeStatus, byDay, eventDays, googleCalendarLink, monthRange, toEvent } from "../../frontend/mobile/src/l4-features/calendar/events.ts";
import { mayReach } from "../../frontend/mobile/src/l4-features/personal/reach.ts";
import { calendarDayFormatter } from "../../frontend/mobile/src/lib/calendar-day.ts";

const now = Date.parse("2027-01-08T10:00:00Z");
const activity = { id: "a1", public_slug: "abcdefghij", title: "Badminton", status: "published", starts_at: "2027-01-08T14:00:00Z", ends_at: "2027-01-08T15:30:00Z" };
const january = monthRange("2027-01");

test("a month runs from midnight to midnight in Malaysia, over the new year too", () => {
  assert.deepEqual(january, { start: "2026-12-31T16:00:00.000Z", end: "2027-01-31T16:00:00.000Z" });
  assert.equal(monthRange("2026-12").end, january.start);
});

test("a booking counts while it is confirmed, waiting, or an offer still open", () => {
  const at = (status, offer_expires_at = null) => activeStatus({ status, offer_expires_at }, now);
  assert.equal(at("confirmed"), "confirmed");
  assert.equal(at("waitlisted"), "waitlisted");
  assert.equal(at("offered", "2027-01-08T10:01:00Z"), "offered");
  assert.equal(at("offered", "2027-01-08T09:59:00Z"), null);
  assert.equal(at("offered"), null);
  assert.equal(at("withdrawn"), null);
});

test("drafts, cancelled activities and those outside the month are left out", () => {
  assert.equal(toEvent(activity, "hosting", january)?.status, "hosting");
  assert.equal(toEvent({ ...activity, status: "cancelled" }, "confirmed", january), null);
  assert.equal(toEvent({ ...activity, status: "draft" }, "hosting", january), null);
  assert.equal(toEvent(activity, "confirmed", monthRange("2027-02")), null);
});

test("one that began last month and ends in this one is shown", () => {
  const late = { ...activity, starts_at: "2026-12-31T14:00:00Z", ends_at: "2026-12-31T17:00:00Z" };
  assert.ok(toEvent(late, "confirmed", january));
  assert.ok(toEvent(late, "confirmed", monthRange("2026-12")));
  assert.ok(!toEvent({ ...late, ends_at: january.start }, "confirmed", january));
});

test("an entry is on every Malaysia day it touches, but not on a day it ends at midnight", () => {
  assert.deepEqual(eventDays({ start: "2027-01-08T14:00:00Z", end: "2027-01-08T15:30:00Z" }), ["2027-01-08"]);
  assert.deepEqual(eventDays({ start: "2027-01-08T14:00:00Z", end: "2027-01-08T16:00:00Z" }), ["2027-01-08"]);
  assert.deepEqual(eventDays({ start: "2027-01-08T14:00:00Z", end: "2027-01-08T16:01:00Z" }), ["2027-01-08", "2027-01-09"]);
});

test("a day lists its entries soonest first", () => {
  const entry = (id, start, end) => ({ id, slug: id, title: id, status: "confirmed", start, end });
  const days = byDay([entry("late", "2027-01-08T12:00:00Z", "2027-01-08T13:00:00Z"), entry("early", "2027-01-08T01:00:00Z", "2027-01-08T02:00:00Z")]);
  assert.deepEqual(days.get("2027-01-08").map(({ id }) => id), ["early", "late"]);
  assert.equal(days.get("2027-01-09"), undefined);
});

test("the Google link has the title, the times and the activity's link, safely encoded", () => {
  const link = new URL(googleCalendarLink({ title: "Tea & chess #2", start: activity.starts_at, end: activity.ends_at }, "https://gatherx.example/share/activity/abcdefghij"));
  assert.equal(link.origin, "https://calendar.google.com");
  assert.equal(link.searchParams.get("text"), "Tea & chess #2");
  assert.equal(link.searchParams.get("dates"), "20270108T140000Z/20270108T153000Z");
  assert.equal(link.searchParams.get("details"), "https://gatherx.example/share/activity/abcdefghij");
  assert.equal([...link.searchParams].length, 4);
});

test("bookings of long ago are not read again", () => {
  assert.ok(mayReach({ activity_starts_at: "2026-12-20T00:00:00Z" }, now));
  assert.ok(!mayReach({ activity_starts_at: "2026-11-20T00:00:00Z" }, now));
});

test("day and month names follow the app's language on Android, which does not know zh-CN", (context) => {
  const Real = Intl.DateTimeFormat;
  // As measured in Hermes on Android: an unknown tag gives the device's language, here English.
  context.mock.method(Intl, "DateTimeFormat", function (locale, options) {
    return new Real(locale === "zh-CN" ? "en-US" : locale, options);
  });
  const month = (locale) => calendarDayFormatter(locale, { month: "long", year: "numeric" })("2026-12-01");
  assert.equal(month("zh-CN"), "2026年12月");
  assert.equal(month("ms"), "Disember 2026");
  assert.equal(month("en"), "December 2026");
  assert.equal(calendarDayFormatter("zh-CN", { weekday: "short" })("2026-12-01"), "周二");
});
