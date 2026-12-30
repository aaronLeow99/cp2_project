import { describe, expect, it } from "vitest";
import {
  isFull,
  levelMismatch,
  moreNeeded,
  phase,
  seatShare,
  seatsLeft,
  timeSpan,
  waitlist,
} from "./activity-facts";

const base = {
  status: "published" as const,
  // Saturday 19 Dec 2026, 20:00 to 22:00 in Kuala Lumpur.
  starts_at: "2026-12-19T12:00:00Z",
  ends_at: "2026-12-19T14:00:00Z",
  min_players: 4,
  max_players: 8,
  waitlist_capacity: 4,
  confirmed_count: 6,
  waitlist_count: 0,
};

describe("seats", () => {
  it("counts free seats and the share taken", () => {
    expect(seatsLeft(base)).toBe(2);
    expect(isFull(base)).toBe(false);
    expect(seatShare(base)).toBe(75);
  });

  it("is full at capacity and never goes negative after a lowered maximum", () => {
    expect(isFull({ ...base, confirmed_count: 8 })).toBe(true);
    expect(seatsLeft({ ...base, confirmed_count: 9 })).toBe(0);
    expect(seatShare({ ...base, confirmed_count: 9 })).toBe(100);
  });

  it("counts players still needed to reach the minimum", () => {
    expect(moreNeeded({ ...base, confirmed_count: 1 })).toBe(3);
    expect(moreNeeded({ ...base, confirmed_count: 4 })).toBe(0);
    expect(moreNeeded(base)).toBe(0);
  });
});

describe("waitlist", () => {
  it("has none when the capacity is 0", () => {
    expect(waitlist({ ...base, waitlist_capacity: 0 })).toEqual({ kind: "none" });
  });

  it("is open below capacity and full at it", () => {
    expect(waitlist({ ...base, waitlist_count: 1 })).toEqual({
      kind: "open",
      count: 1,
      capacity: 4,
    });
    expect(waitlist({ ...base, waitlist_count: 4 })).toEqual({ kind: "full", count: 4 });
  });
});

describe("phase", () => {
  const before = new Date("2026-12-19T11:59:59Z");
  it("follows the half-open time range", () => {
    expect(phase(base, before)).toBe("upcoming");
    expect(phase(base, new Date("2026-12-19T12:00:00Z"))).toBe("started");
    expect(phase(base, new Date("2026-12-19T14:00:00Z"))).toBe("ended");
  });

  it("puts the status first", () => {
    expect(phase({ ...base, status: "cancelled" }, before)).toBe("cancelled");
    expect(phase({ ...base, status: "completed" }, before)).toBe("ended");
  });
});

describe("levelMismatch", () => {
  it("is a note only where the activity has one level and the participant another", () => {
    expect(levelMismatch("all_levels", "beginner")).toBe(false);
    expect(levelMismatch("advanced", "advanced")).toBe(false);
    expect(levelMismatch("advanced", "beginner")).toBe(true);
    expect(levelMismatch("beginner", null)).toBe(false);
  });
});

describe("timeSpan", () => {
  it("shows times only on one day, in Kuala Lumpur time", () => {
    expect(timeSpan(base.starts_at, base.ends_at, "en")).toBe("20:00 – 22:00");
  });

  it("shows dates when the activity runs past midnight", () => {
    expect(timeSpan("2026-12-19T15:00:00Z", "2026-12-19T17:00:00Z", "en")).toBe(
      "19 Dec 2026, 23:00 – 20 Dec 2026, 01:00",
    );
  });
});
