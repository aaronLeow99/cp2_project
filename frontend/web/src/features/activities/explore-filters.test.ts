import { describe, expect, it } from "vitest";
import {
  NO_FILTERS,
  addDays,
  chosenFilters,
  cleared,
  dayStart,
  parseDay,
  presetDays,
  presetOf,
  readExploreParams,
  toBrowseQuery,
  today,
  writeFilters,
} from "./explore-filters";

// Kuala Lumpur is UTC+8 with no daylight saving: 00:00 there is 16:00 UTC the day before.
const kl = (local: string) => new Date(`${local}+08:00`);

describe("days", () => {
  it("accepts only real calendar days", () => {
    expect(parseDay("2026-12-19")).toBe("2026-12-19");
    expect(parseDay("2028-02-29")).toBe("2028-02-29");
    for (const value of ["2026-02-30", "2026-13-01", "2026-1-01", "19-12-2026", "", null]) {
      expect(parseDay(value)).toBeNull();
    }
  });

  it("adds days across months and years", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
  });

  it("takes today in Kuala Lumpur, not in UTC or the browser's zone", () => {
    expect(today(kl("2026-12-18T23:59:59"))).toBe("2026-12-18");
    expect(today(kl("2026-12-19T00:00:00"))).toBe("2026-12-19");
    // 17:00 UTC on Friday is already 01:00 on Saturday in Kuala Lumpur.
    expect(today(new Date("2026-12-18T17:00:00Z"))).toBe("2026-12-19");
  });

  it("starts a day at 00:00 Kuala Lumpur time", () => {
    expect(dayStart("2026-12-19")).toBe("2026-12-18T16:00:00.000Z");
  });
});

describe("presets", () => {
  it("covers today, tomorrow, and today plus the next 6 days", () => {
    const now = kl("2026-12-28T10:00:00");
    expect(presetDays("any", now)).toBeNull();
    expect(presetDays("today", now)).toEqual({ from: "2026-12-28", to: "2026-12-28" });
    expect(presetDays("tomorrow", now)).toEqual({ from: "2026-12-29", to: "2026-12-29" });
    expect(presetDays("week", now)).toEqual({ from: "2026-12-28", to: "2027-01-03" });
  });

  it.each([
    ["Monday 00:00", "2026-12-14T00:00:00", "2026-12-19", "2026-12-20"],
    ["Friday 23:59", "2026-12-18T23:59:59", "2026-12-19", "2026-12-20"],
    ["Saturday 00:00", "2026-12-19T00:00:00", "2026-12-19", "2026-12-20"],
    ["Saturday 23:59", "2026-12-19T23:59:59", "2026-12-19", "2026-12-20"],
    ["Sunday 00:00", "2026-12-20T00:00:00", "2026-12-20", "2026-12-20"],
    ["Sunday 23:59", "2026-12-20T23:59:59", "2026-12-20", "2026-12-20"],
    ["the next Monday 00:00", "2026-12-21T00:00:00", "2026-12-26", "2026-12-27"],
  ])("this weekend on %s runs %s to %s", (_, local, from, to) => {
    expect(presetDays("weekend", kl(local))).toEqual({ from, to });
  });

  it("names the preset that matches the days, or none for other days", () => {
    const friday = kl("2026-12-18T12:00:00");
    expect(presetOf(null, null, friday)).toBe("any");
    expect(presetOf("2026-12-19", "2026-12-20", friday)).toBe("weekend");
    expect(presetOf("2026-12-18", "2026-12-24", friday)).toBe("week");
    expect(presetOf("2026-12-12", "2026-12-13", friday)).toBeNull();
  });
});

describe("URL parameters", () => {
  const read = (query: string) => readExploreParams(new URLSearchParams(query));

  it("reads every filter, and keeps cat for the page to check", () => {
    expect(
      read(
        "cat=badminton&from=2026-12-19&to=2026-12-20&level=beginner&weekend=1&time=evening&max=1000&seats=2&sort=fee_asc",
      ),
    ).toEqual({
      filters: {
        cat: "badminton",
        from: "2026-12-19",
        to: "2026-12-20",
        level: "beginner",
        weekend: true,
        time: "evening",
        price: null,
        max: 1000,
        seats: 2,
      },
      sort: "fee_asc",
      invalid: [],
    });
    expect(read("")).toEqual({ filters: NO_FILTERS, sort: "soonest", invalid: [] });
  });

  it.each([
    ["price=cheap", ["price"]],
    ["from=2026-12-19", ["from"]],
    ["from=2026-12-20&to=2026-12-19", ["from", "to"]],
    ["from=2026-02-30&to=2026-03-01", ["from", "to"]],
    ["area=pj", ["area"]],
    [
      "level=expert&weekend=yes&time=noon&max=7&seats=0&sort=random",
      ["level", "weekend", "time", "max", "seats", "sort"],
    ],
  ])("drops %s", (query, invalid) => {
    const { filters, sort, invalid: dropped } = read(query);
    expect([...dropped].sort()).toEqual([...invalid].sort());
    expect(filters).toEqual(NO_FILTERS);
    expect(sort).toBe("soonest");
  });

  it("drops an upper price next to Free", () => {
    expect(read("price=free&max=1000")).toMatchObject({
      filters: { price: "free", max: null },
      invalid: ["max"],
    });
  });

  it("names the filters in use, and takes one away with all its parameters", () => {
    const params = new URLSearchParams(
      "q=doubles&cat=sports&from=2026-12-19&to=2026-12-19&weekend=1&max=1000&sort=fee_asc",
    );
    const { filters } = readExploreParams(params);
    expect(chosenFilters(filters)).toEqual(["cat", "days", "weekend", "price"]);
    expect(chosenFilters(NO_FILTERS)).toEqual([]);
    for (const key of ["days", "price"] as const) {
      const left = { ...filters, ...cleared(key) };
      expect(chosenFilters(left)).not.toContain(key);
      expect(chosenFilters(left)).toHaveLength(3);
    }
    writeFilters(params, { ...cleared("days"), ...cleared("weekend") });
    expect(params.toString()).toBe("q=doubles&cat=sports&max=1000&sort=fee_asc");
  });
});

describe("the list's query", () => {
  it("sends the days as a half-open Kuala Lumpur range ending after Sunday 23:59", () => {
    const filters = { ...NO_FILTERS, from: "2026-12-19", to: "2026-12-20" };
    expect(toBrowseQuery(filters, {})).toEqual({
      browse: true,
      from_at: "2026-12-18T16:00:00.000Z",
      until_at: "2026-12-20T16:00:00.000Z",
    });
  });

  it("sends only what is chosen, by the names the server uses", () => {
    expect(toBrowseQuery(NO_FILTERS, {})).toEqual({ browse: true });
    expect(
      toBrowseQuery(
        {
          ...NO_FILTERS,
          cat: "sports",
          level: "beginner",
          weekend: true,
          time: "morning",
          max: 2000,
          seats: 4,
        },
        { categoryId: "cat-sports", q: "doubles", sort: "seats_desc" },
      ),
    ).toEqual({
      browse: true,
      category_id: "cat-sports",
      q: "doubles",
      level: "beginner",
      weekend: true,
      time_of_day: "morning",
      max_fee_minor_units: 2000,
      min_seats_left: 4,
      sort: "seats_desc",
    });
  });
});
