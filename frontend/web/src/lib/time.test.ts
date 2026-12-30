import { describe, expect, it } from "vitest";
import {
  APP_TIME_ZONE,
  formatDate,
  formatDateTime,
  formatOrdinal,
  formatBadge,
  formatDay,
  formatTime,
  formatTimeRange,
  fromLocalInput,
  toLocalInput,
  weekendRange,
} from "./time";

// 2026-12-10 20:00 in Kuala Lumpur (UTC+8).
const EVENING = "2026-12-10T12:00:00Z";

describe("time", () => {
  it("shows Kuala Lumpur time by default", () => {
    expect(APP_TIME_ZONE).toBe("Asia/Kuala_Lumpur");
    expect(formatDate(EVENING, "en")).toBe("10 Dec 2026");
    expect(formatTime(EVENING, "en")).toBe("20:00");
    expect(formatDateTime(new Date(EVENING), "en")).toBe("10 Dec 2026, 20:00");
  });

  it("shows a calendar badge", () => {
    expect(formatBadge(EVENING, "en")).toEqual({ month: "Dec", day: "10" });
  });

  it.each([
    ["Thursday", "2026-12-10T12:00:00Z", "2026-12-11T16:00:00.000Z", "2026-12-13T16:00:00.000Z"],
    ["Saturday", "2026-12-12T03:00:00Z", "2026-12-11T16:00:00.000Z", "2026-12-13T16:00:00.000Z"],
    // Sunday 00:30 in Kuala Lumpur is still Saturday in UTC.
    ["Sunday", "2026-12-12T16:30:00Z", "2026-12-11T16:00:00.000Z", "2026-12-13T16:00:00.000Z"],
    ["Monday", "2026-12-13T16:30:00Z", "2026-12-18T16:00:00.000Z", "2026-12-20T16:00:00.000Z"],
  ])("finds the weekend on a %s in Kuala Lumpur", (_day, now, from, until) => {
    expect(weekendRange(new Date(now))).toEqual({ from, until });
  });

  it.each([
    ["en", "Thu, 10 Dec"],
    ["zh-CN", "12月10日 周四"],
    ["ms", "Kha, 10 Dis"],
  ] as const)("shows a short day in %s", (locale, day) => {
    expect(formatDay(EVENING, locale)).toBe(day);
    expect(formatDay("2026-12-10T16:30:00Z", "en")).toBe("Fri, 11 Dec");
  });

  it.each([
    ["en", "10 Dec 2026", "20:00"],
    ["zh-CN", "2026-12-10", "下午 8:00"],
    ["ms", "10 Dis 2026", "20.00"],
  ] as const)("formats in %s", (locale, date, time) => {
    expect(formatDate(EVENING, locale)).toBe(date);
    expect(formatTime(EVENING, locale)).toBe(time);
  });

  // The same strings as tests/mobile/time.test.mjs: the Android app shows the web's text.
  it.each([
    [
      "en",
      "10 Dec 2026, 20:00",
      "10 Dec 2026, 20:00 – 22:00",
      "10 Dec 2026, 20:00 – 11 Dec 2026, 01:00",
    ],
    [
      "zh-CN",
      "2026-12-10 下午 8:00",
      "2026-12-10 下午 8:00 – 下午 10:00",
      "2026-12-10 下午 8:00 – 2026-12-11 上午 1:00",
    ],
    [
      "ms",
      "10 Dis 2026, 20.00",
      "10 Dis 2026, 20.00 – 22.00",
      "10 Dis 2026, 20.00 – 11 Dis 2026, 01.00",
    ],
  ] as const)("shows date and time and ranges in %s", (locale, dateTime, sameDay, nextDay) => {
    expect(formatDateTime(EVENING, locale)).toBe(dateTime);
    expect(formatTimeRange(EVENING, "2026-12-10T14:00:00Z", locale)).toBe(sameDay);
    expect(formatTimeRange(EVENING, "2026-12-10T17:00:00Z", locale)).toBe(nextDay);
  });

  it("moves to the next local day across UTC+8 midnight", () => {
    expect(formatDateTime("2026-12-10T16:30:00Z", "en")).toBe("11 Dec 2026, 00:30");
  });

  it.each([
    ["en", ["1st", "2nd", "3rd", "4th", "11th", "22nd"]],
    ["zh-CN", ["第 1", "第 2", "第 3", "第 4", "第 11", "第 22"]],
    ["ms", ["ke-1", "ke-2", "ke-3", "ke-4", "ke-11", "ke-22"]],
  ] as const)("numbers places in an order in %s", (locale, shown) => {
    expect([1, 2, 3, 4, 11, 22].map((number) => formatOrdinal(number, locale))).toEqual(shown);
  });

  it("honours another zone", () => {
    expect(formatDateTime(EVENING, "en", "UTC")).toBe("10 Dec 2026, 12:00");
  });

  it("writes the date once for a same-day range", () => {
    expect(formatTimeRange(EVENING, "2026-12-10T14:00:00Z", "en")).toBe(
      "10 Dec 2026, 20:00 – 22:00",
    );
  });

  it("writes both dates when the range crosses local midnight", () => {
    expect(formatTimeRange(EVENING, "2026-12-10T17:00:00Z", "en")).toBe(
      "10 Dec 2026, 20:00 – 11 Dec 2026, 01:00",
    );
  });

  it("round-trips datetime-local values through UTC", () => {
    expect(toLocalInput(EVENING)).toBe("2026-12-10T20:00");
    expect(fromLocalInput("2026-12-10T20:00")).toBe("2026-12-10T12:00:00.000Z");
    expect(fromLocalInput(toLocalInput("2026-12-31T23:45:00Z"))).toBe("2026-12-31T23:45:00.000Z");
    expect(fromLocalInput("2026-12-10T20:00", "UTC")).toBe("2026-12-10T20:00:00.000Z");
  });

  it.each(["", "2026-12-10", "2026-12-10 20:00", "2026-02-30T10:00", "2026-12-10T24:00"])(
    "rejects %j",
    (value) => {
      expect(fromLocalInput(value)).toBeNull();
    },
  );
});
