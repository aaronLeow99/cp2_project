import { describe, expect, it } from "vitest";
import {
  isFull,
  level,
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
  skill_min: 1,
  skill_max: 5,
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

describe("level", () => {
  it("reads the full range as all levels, else one level or a range", () => {
    expect(level(base)).toEqual({ kind: "all" });
    expect(level({ ...base, skill_min: 3, skill_max: 3 })).toEqual({ kind: "one", level: 3 });
    expect(level({ ...base, skill_min: 2, skill_max: 4 })).toEqual({
      kind: "range",
      min: 2,
      max: 4,
    });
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
