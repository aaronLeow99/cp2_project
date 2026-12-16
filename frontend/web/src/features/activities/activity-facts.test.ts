import { describe, expect, it } from "vitest";
import { activityFacts, holdsPlace } from "./activity-facts";

const future = "2046-04-20T12:00:00Z";
const now = Date.parse("2046-04-19T12:00:00Z");
const activity = {
  status: "published",
  ends_at: future,
  confirmed_count: 6,
  min_players: 8,
  max_players: 10,
  waitlist_count: 1,
  waitlist_capacity: 2,
} as const;

describe("activity facts", () => {
  it("counts players needed and flags reaching capacity", () => {
    expect(activityFacts(activity, now)).toMatchObject({
      needed: 2,
      full: false,
      waitlistFull: false,
    });
    expect(activityFacts({ ...activity, confirmed_count: 8 }, now).needed).toBe(0);
    expect(
      activityFacts({ ...activity, confirmed_count: 10, waitlist_count: 2 }, now),
    ).toMatchObject({
      needed: 0,
      full: true,
      waitlistFull: true,
    });
  });

  it("suppresses the minimum-player message after cancellation or completion", () => {
    expect(activityFacts({ ...activity, status: "cancelled" }, now)).toMatchObject({
      cancelled: true,
      ended: false,
      needed: 0,
    });
    expect(activityFacts({ ...activity, status: "completed" }, now)).toMatchObject({
      ended: true,
      needed: 0,
    });
    expect(activityFacts(activity, Date.parse(future))).toMatchObject({ ended: true, needed: 0 });
  });

  it("recognises only confirmed and offered seats", () => {
    expect(holdsPlace({ status: "confirmed" })).toBe(true);
    expect(holdsPlace({ status: "offered" })).toBe(true);
    expect(holdsPlace({ status: "waitlisted" })).toBe(false);
    expect(holdsPlace({ status: "cancelled" })).toBe(false);
    expect(holdsPlace(null)).toBe(false);
  });
});
