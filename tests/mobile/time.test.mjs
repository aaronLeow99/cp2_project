import assert from "node:assert/strict";
import { test } from "node:test";

// The web and the Android app share this file (frontend/shared/i18n/src/time.ts). These expected
// strings are the same as in frontend/web/src/lib/time.test.ts: if either side drifts, one fails.
import {
  APP_TIME_ZONE,
  formatBadge,
  formatDate,
  formatDateTime,
  formatDay,
  formatTime,
  formatTimeRange,
} from "../../frontend/shared/i18n/src/time.ts";

// 2026-12-10 20:00 in Kuala Lumpur (UTC+8).
const EVENING = "2026-12-10T12:00:00Z";

test("times show in Malaysia time whatever the device zone", () => {
  assert.equal(APP_TIME_ZONE, "Asia/Kuala_Lumpur");
  assert.equal(formatDate(EVENING, "en"), "10 Dec 2026");
  assert.equal(formatTime(EVENING, "en"), "20:00");
  assert.equal(formatDateTime(new Date(EVENING), "en"), "10 Dec 2026, 20:00");
  assert.equal(formatDateTime("2026-12-10T16:30:00Z", "en"), "11 Dec 2026, 00:30");
  assert.equal(formatDateTime(EVENING, "en", "UTC"), "10 Dec 2026, 12:00");
});

test("each language formats dates and times as the web does", () => {
  const expected = {
    en: { date: "10 Dec 2026", time: "20:00", day: "Thu, 10 Dec", dateTime: "10 Dec 2026, 20:00" },
    "zh-CN": { date: "2026-12-10", time: "下午 8:00", day: "12月10日 周四", dateTime: "2026-12-10 下午 8:00" },
    ms: { date: "10 Dis 2026", time: "20.00", day: "Kha, 10 Dis", dateTime: "10 Dis 2026, 20.00" },
  };
  for (const [locale, want] of Object.entries(expected)) {
    assert.equal(formatDate(EVENING, locale), want.date, `${locale} date`);
    assert.equal(formatTime(EVENING, locale), want.time, `${locale} time`);
    assert.equal(formatDay(EVENING, locale), want.day, `${locale} day`);
    assert.equal(formatDateTime(EVENING, locale), want.dateTime, `${locale} date and time`);
  }
  assert.deepEqual(formatBadge(EVENING, "en"), { month: "Dec", day: "10" });
});

test("a range writes the date once on the same day and twice across local midnight", () => {
  const expected = {
    en: ["10 Dec 2026, 20:00 – 22:00", "10 Dec 2026, 20:00 – 11 Dec 2026, 01:00"],
    "zh-CN": ["2026-12-10 下午 8:00 – 下午 10:00", "2026-12-10 下午 8:00 – 2026-12-11 上午 1:00"],
    ms: ["10 Dis 2026, 20.00 – 22.00", "10 Dis 2026, 20.00 – 11 Dis 2026, 01.00"],
  };
  for (const [locale, [sameDay, nextDay]] of Object.entries(expected)) {
    assert.equal(formatTimeRange(EVENING, "2026-12-10T14:00:00Z", locale), sameDay, `${locale} same day`);
    assert.equal(formatTimeRange(EVENING, "2026-12-10T17:00:00Z", locale), nextDay, `${locale} next day`);
  }
});
