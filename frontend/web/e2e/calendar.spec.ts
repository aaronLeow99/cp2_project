import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

test.use({ timezoneId: "America/New_York" });

const date = "2027-01-01";
const month = `/calendar?view=month&date=${date}`;
const week = `/calendar?view=week&date=${date}`;
const empty = "/calendar?view=month&date=2027-04-01";
const web = path.join(import.meta.dirname, "..");
const dist = path.join(web, "dist");
const csp =
  "default-src 'self'; img-src 'self' data: blob:; connect-src 'self' wss:; frame-ancestors 'none'";
const viewer = "00000000-0000-4000-8000-000000000001";
const titles = {
  en: ["New Year's badminton", "Futsal with friends", "Board games", "Saturday doubles"],
  "zh-CN": ["跨年羽毛球", "周五五人足球", "周末桌游", "周末双打"],
  ms: ["Badminton tahun baharu", "Futsal bersama rakan", "Permainan papan", "Beregu Sabtu"],
};
type Locale = keyof typeof titles;

async function mockCalendar(page: Page, locale: Locale = "en") {
  await page.route("**/api/v1/**", (route) => route.fulfill({ status: 404, json: {} }));
  await page.route("**/api/v1/users/me", (route) =>
    route.fulfill({
      json: {
        id: viewer,
        email: "ada@example.com",
        email_verified: true,
        username: "ada",
        display_name: "Ada Lim",
        roles: ["participant"],
        interests: [],
        consents: [],
        home_area_id: "00000000-0000-4000-8000-000000000100",
      },
    }),
  );
  await page.route("**/api/v1/users/me/settings", (route) =>
    route.fulfill({ json: { locale, theme: "system" } }),
  );
  await page.route("**/api/v1/regions?*", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/v1/categories", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/v1/users/me/category-prefs", (route) =>
    route.fulfill({ json: { category_ids: [], is_default: true } }),
  );
  await page.route("**/api/v1/recommendations?*", (route) =>
    route.fulfill({ json: { items: [], snapshot_id: null } }),
  );
  await page.route("**/api/v1/notifications/unread-count", (route) =>
    route.fulfill({ json: { unread_count: 0 } }),
  );
  await page.routeWebSocket("**/ws/me*", () => {});

  const starts = [
    "2026-12-31T16:30:00Z",
    "2027-01-01T10:00:00Z",
    "2027-01-02T06:30:00Z",
    "2027-01-02T09:00:00Z",
    "2027-01-02T11:00:00Z",
  ];
  const records = (["confirmed", "confirmed", "waitlisted", "offered", "offered"] as const).map(
    (status, index) => {
      const id = `00000000-0000-4000-8000-00000000010${index}`;
      const offer_expires_at = index === 4 ? "2010-12-30T09:00:00Z" : "2099-01-02T08:30:00Z";
      return {
        activity: {
          id,
          title: titles[locale][index] ?? "Expired offer",
          public_slug: `Calendar0${index}`,
          starts_at: starts[index],
          ends_at: new Date(Date.parse(starts[index]) + 90 * 60_000).toISOString(),
          status: "published",
          venue: { address: "PRIVATE VENUE", latitude: 3.9876, longitude: 101.5432 },
          viewer: { rsvp: { status, offer_expires_at } },
        },
        rsvp: { activity_id: id, activity_starts_at: starts[index], status, offer_expires_at },
      };
    },
  );
  await page.route("**/api/v1/activities?*", (route) => {
    const filters = new URL(route.request().url()).searchParams;
    const items = filters.get("mine") === "true" ? [records[1].activity] : [];
    return route.fulfill({ json: { items, next_cursor: null } });
  });
  await page.route("**/api/v1/users/me/rsvps?*", (route) => {
    const filters = new URL(route.request().url()).searchParams;
    const secondPage = filters.has("cursor");
    const rows = secondPage ? records.slice(2) : records.slice(0, 2);
    return route.fulfill({
      json: { items: rows.map(({ rsvp }) => rsvp), next_cursor: secondPage ? null : "next" },
    });
  });
  for (const { activity } of records) {
    await page.route(`**/api/v1/activities/${activity.id}`, (route) =>
      route.fulfill({ json: activity }),
    );
  }
  await page.route("**/api/v1/activities/Calendar00/ics", (route) =>
    route.fulfill({ contentType: "text/calendar", body: "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n" }),
  );
}

test("loads FullCalendar on demand and renders both views under the existing production CSP", async ({
  page,
}) => {
  // Serve the real production HTML and assets. Vite dev injects scripts and styles for HMR.
  if (!existsSync(path.join(dist, "index.html"))) {
    execFileSync(process.execPath, [path.join(web, "node_modules/vite/bin/vite.js"), "build"], {
      cwd: web,
    });
  }
  await mockCalendar(page);
  await page.route(/\/(?:calendar)?(?:\?.*)?$/, (route) =>
    route.fulfill({
      path: path.join(dist, "index.html"),
      headers: { "Content-Security-Policy": csp },
    }),
  );
  await page.route(/\/assets\/[^/]+$/, (route) =>
    route.fulfill({
      path: path.join(dist, "assets", path.basename(new URL(route.request().url()).pathname)),
    }),
  );
  await page.route("**/theme-init.js", (route) =>
    route.fulfill({ path: path.join(dist, "theme-init.js") }),
  );
  await page.addInitScript(() => {
    Object.defineProperty(window, "calendarCspViolations", { value: [] });
    document.addEventListener("securitypolicyviolation", (event) => {
      Reflect.get(window, "calendarCspViolations").push(
        `${event.effectiveDirective} ${event.blockedURI}`,
      );
    });
  });
  const scripts = new Set<string>();
  page.on("request", (request) => {
    if (request.resourceType() === "script") scripts.add(request.url());
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "For You", exact: true })).toBeVisible();
  expect([...scripts].some((url) => url.includes("/assets/CalendarRoute-"))).toBe(false);
  await page.getByRole("link", { name: "Calendar", exact: true }).click();
  const grid = page.locator(".gatherx-calendar");
  await expect(page.getByRole("heading", { name: "Calendar", exact: true })).toBeVisible();
  expect([...scripts].some((url) => url.includes("/assets/CalendarRoute-"))).toBe(true);
  await page.goto(month);
  await expect(grid.getByText("00:30", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Futsal with friends.*Hosting/ })).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Board games.*Waitlisted/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Saturday doubles.*Seat offered/ })).toBeVisible();
  await expect(page.getByText("Expired offer")).toHaveCount(0);
  await page.getByRole("button", { name: "Week", exact: true }).click();
  await expect(page).toHaveURL(/view=week&date=2027-01-01/);
  await expect(grid.getByText(titles.en[0], { exact: true })).toBeVisible();
  await grid.getByText(titles.en[0], { exact: true }).click();
  const exports = page.getByRole("group", { name: "Calendar exports" });
  await expect(exports.getByText("1 Jan 2027, 00:30 – 02:00")).toBeVisible();
  const google = new URL(
    (await exports.getByRole("link", { name: "Add to Google Calendar" }).getAttribute("href"))!,
  );
  expect(google.origin + google.pathname).toBe("https://calendar.google.com/calendar/render");
  expect(Object.fromEntries(google.searchParams)).toEqual({
    action: "TEMPLATE",
    text: titles.en[0],
    dates: "20261231T163000Z/20261231T180000Z",
    details: new URL("/a/Calendar00", page.url()).href,
  });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    exports.getByRole("button", { name: "Download .ics" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("gatherx.ics");
  expect(await download.failure()).toBeNull();
  const axe = await new AxeBuilder({ page }).analyze();
  expect(
    axe.violations.filter(({ impact }) => impact === "serious" || impact === "critical"),
  ).toEqual([]);
  expect(await page.evaluate(() => Reflect.get(window, "calendarCspViolations"))).toEqual([]);
});

test("keeps the empty calendar navigable on a 390px dark viewport", async ({ page }) => {
  await mockCalendar(page);
  await page.setViewportSize({ width: 390, height: 812 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(empty);
  await expect(page.getByText("No activities in this period.")).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/dark/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Previous period" }).click();
  await expect(page).toHaveURL(/date=2027-03-01/);
  await page.goBack();
  await expect(page).toHaveURL(/date=2027-04-01/);
});

for (const locale of ["zh-CN", "ms"] as const) {
  for (const width of [390, 1440]) {
    test(`review screenshots ${locale} ${width}`, async ({ page }) => {
      test.skip(process.env.SCREENSHOTS !== "1", "Set SCREENSHOTS=1 to capture review screenshots");
      await mockCalendar(page, locale);
      const colorScheme = width === 390 ? "dark" : "light";
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
        encoding: "utf8",
      }).trim();
      const shots = path.join(web, "screenshots", commit);
      const take = (state: string) =>
        page.screenshot({
          path: path.join(shots, `calendar-${locale}-${width}-${colorScheme}-${state}.png`),
          fullPage: true,
        });
      for (const [state, url] of [
        ["month", month],
        ["week", week],
      ]) {
        await page.goto(url);
        const event = page
          .locator(".gatherx-calendar")
          .getByText(titles[locale][0], { exact: true });
        await expect(event).toBeVisible();
        await take(state);
        if (state === "month") {
          await event.click();
          await expect(page.getByRole("button", { name: /\.ics/ })).toBeVisible();
          await take("exports");
        }
      }
      await page.goto(empty);
      await expect(
        page.getByText(locale === "ms" ? "Tiada aktiviti dalam tempoh ini." : "这段时间没有活动。"),
      ).toBeVisible();
      await take("empty");
    });
  }
}
